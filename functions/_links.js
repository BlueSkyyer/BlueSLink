import { HttpError } from './_auth.js'

const SLUG_CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
const RESERVED_SLUGS = new Set(['api', 'asset', 'functions', 'create', 'index', '404', '_auth', '_links', 'cdn-cgi'])

export function randomSlug() {
    let slug = ''
    const bytes = new Uint8Array(8)
    while (slug.length < 6) {
        crypto.getRandomValues(bytes)
        for (const byte of bytes) {
            if (byte >= 248) continue
            slug += SLUG_CHARS[byte % SLUG_CHARS.length]
            if (slug.length === 6) break
        }
    }
    return slug
}

export function validateSlug(slug) {
    if (typeof slug !== 'string' || !/^[a-z0-9_-]{2,32}$/i.test(slug)) {
        throw new HttpError(400, '短链标识必须为 2–32 位字母、数字、下划线或连字符。')
    }
    if (RESERVED_SLUGS.has(slug.toLowerCase())) throw new HttpError(400, '不能使用保留的短链标识。')
    return slug
}

export function validateUrl(value, requestUrl) {
    const url = typeof value === 'string' ? value.trim() : ''
    let target
    if (/^https?:\/\//i.test(url)) {
        try {
            target = new URL(url)
        } catch {
            // 无效 URL 由下方统一处理。
        }
    }
    if (!target) throw new HttpError(400, '请输入有效的 HTTP 或 HTTPS 链接。')

    const hostname = parsed => parsed.hostname.toLowerCase().replace(/\.+$/, '')
    if (hostname(target) === hostname(new URL(requestUrl))) {
        throw new HttpError(400, '不能缩短指向本站的链接。')
    }
    return target.href
}

export function linkCategory(url) {
    let host
    try {
        host = new URL(url).hostname.toLowerCase().replace(/\.+$/, '')
    } catch {
        return 'other'
    }
    if (host === 'pan.baidu.com' || host.endsWith('.pan.baidu.com')) return 'baidu'
    if (host === 'pan.quark.cn' || host.endsWith('.pan.quark.cn')) return 'quark'
    return 'other'
}

export function validateNote(value) {
    if (typeof value !== 'string' || value.length > 120) {
        throw new HttpError(400, '备注须为不超过 120 个字符的文本。')
    }
    return value.trim()
}

export function formatTime() {
    return new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric',
        hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).format(new Date())
}

export async function createLink(db, request, data) {
    const url = validateUrl(data.url, request.url)
    const customSlug = data.slug === undefined ? null : validateSlug(data.slug)
    const note = data.note === undefined ? '' : validateNote(data.note)
    const origin = new URL(request.url).origin
    const result = (slug, created) => ({ slug, link: `${origin}/${encodeURIComponent(slug)}`, created })
    const ip = request.headers.get('x-forwarded-for') || request.headers.get('clientIP') || null
    const ua = request.headers.get('user-agent') || null
    const createdAt = formatTime()

    for (let attempt = 0; attempt < 10; attempt++) {
        const slug = customSlug || randomSlug()
        const insert = await db.prepare(`
            INSERT INTO links (url, slug, ip, status, ua, create_time, note)
            SELECT ?, ?, ?, 1, ?, ?, ?
            WHERE NOT EXISTS (SELECT 1 FROM links WHERE slug = ?)
              AND (? = 1 OR NOT EXISTS (SELECT 1 FROM links WHERE url = ? AND status = 1))
        `).bind(url, slug, ip, ua, createdAt, note, slug, customSlug ? 1 : 0, url).run()
        if (insert.meta.changes > 0) return result(slug, true)

        if (customSlug) {
            const existing = await db.prepare('SELECT url FROM links WHERE slug = ? ORDER BY id LIMIT 1').bind(slug).first()
            if (existing?.url === url) return result(slug, false)
            if (existing) throw new HttpError(409, '短链标识已被使用。')
        } else {
            const existing = await db.prepare('SELECT slug FROM links WHERE url = ? AND status = 1 ORDER BY id LIMIT 1').bind(url).first()
            if (existing?.slug) return result(existing.slug, false)
        }
    }
    throw new HttpError(503, '暂时无法创建短链，请重试。')
}

export const LINK_FIELDS = `l.id, l.url, l.slug, l.note, l.status, l.create_time,
    (SELECT COUNT(*) FROM logs WHERE logs.slug = l.slug) AS clicks`
