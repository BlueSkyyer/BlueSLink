import { errorResponse, getDatabase, HttpError, jsonResponse, readJson, requireAuth } from '../../_auth.js'
import { LINK_FIELDS, linkCategory, validateNote, validateSlug, validateUrl } from '../../_links.js'

async function updateLink(db, request, slug) {
    const data = await readJson(request)
    const url = 'url' in data ? validateUrl(data.url, request.url) : null
    const newSlug = 'slug' in data ? validateSlug(data.slug) : slug
    let status = null
    if ('status' in data) {
        if (![0, 1].includes(data.status)) throw new HttpError(400, '状态必须为 0 或 1。')
        status = data.status
    }
    const note = 'note' in data ? validateNote(data.note) : null
    if (!['url', 'slug', 'status', 'note'].some(field => field in data)) {
        throw new HttpError(400, '请提供需要更新的链接、标识、状态或备注。')
    }

    const [, updated, record, existing] = await db.batch([
        db.prepare(`
            UPDATE logs SET slug = ? WHERE slug = ? AND ? <> ?
              AND EXISTS (SELECT 1 FROM links WHERE slug = ?)
              AND NOT EXISTS (SELECT 1 FROM links WHERE slug = ?)
        `).bind(newSlug, slug, newSlug, slug, slug, newSlug),
        db.prepare(`
            UPDATE links SET url = COALESCE(?, url), slug = ?, status = COALESCE(?, status), note = COALESCE(?, note)
            WHERE id = (SELECT id FROM links WHERE slug = ? ORDER BY id LIMIT 1)
              AND (? = ? OR NOT EXISTS (SELECT 1 FROM links WHERE slug = ?))
        `).bind(url, newSlug, status, note, slug, slug, newSlug, newSlug),
        db.prepare(`SELECT ${LINK_FIELDS} FROM links l WHERE l.slug = ? ORDER BY l.id LIMIT 1`).bind(newSlug),
        db.prepare('SELECT id FROM links WHERE slug = ? LIMIT 1').bind(slug)
    ])
    if (!updated.meta.changes) {
        if (existing.results.length) throw new HttpError(409, '短链标识已被使用。')
        throw new HttpError(404, '短链不存在。')
    }
    const link = record.results[0]
    return jsonResponse({ ...link, category: linkCategory(link.url) })
}

export async function onRequest({ request, env, params }) {
    try {
        await requireAuth(request, env)
        const slug = params.slug
        if (request.method === 'PATCH') return await updateLink(getDatabase(env), request, slug)
        if (request.method === 'DELETE') {
            const db = getDatabase(env)
            const [, deleted] = await db.batch([
                db.prepare('DELETE FROM logs WHERE slug = ?').bind(slug),
                db.prepare('DELETE FROM links WHERE slug = ?').bind(slug)
            ])
            if (!deleted.meta.changes) throw new HttpError(404, '短链不存在。')
            return jsonResponse({ deleted: true })
        }
        return jsonResponse({ message: '仅支持 PATCH 和 DELETE。' }, 405, { Allow: 'PATCH, DELETE' })
    } catch (error) {
        return errorResponse(error)
    }
}
