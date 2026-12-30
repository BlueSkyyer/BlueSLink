const SESSION_COOKIE = 'blueslink_session'
const SESSION_MAX_AGE = 7 * 24 * 60 * 60
const encoder = new TextEncoder()

export class HttpError extends Error {
    constructor(status, message) {
        super(message)
        this.status = status
    }
}

export function jsonResponse(data, status = 200, headers = {}) {
    return Response.json(data, {
        status,
        headers: { 'Cache-Control': 'no-store', ...headers }
    })
}

export function errorResponse(error, headers) {
    return error instanceof HttpError
        ? jsonResponse({ message: error.message }, error.status, headers)
        : jsonResponse({ message: '服务器处理请求失败。' }, 500, headers)
}

export function getDatabase(env) {
    if (!env.DB) throw new HttpError(503, '未配置 D1 数据库绑定（DB）。')
    return env.DB
}

export async function readJson(request) {
    const data = await request.json().catch(() => null)
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new HttpError(400, '请求体必须是有效的 JSON 对象。')
    }
    return data
}

export function checkOrigin(request) {
    const origin = request.headers.get('Origin')
    if (origin !== null && origin !== new URL(request.url).origin) {
        throw new HttpError(403, '不允许跨站操作。')
    }
}

export function adminOrigin(request, env) {
    const url = new URL(request.url)
    const local = ['localhost', '127.0.0.1'].includes(url.hostname)
    if (env.ADMIN_ORIGIN ? url.origin !== env.ADMIN_ORIGIN : !local) {
        throw new HttpError(403, '请从正式管理域名登录。')
    }
    return url
}

export async function keyCount(env) {
    const row = await getDatabase(env).prepare('SELECT COUNT(*) AS total FROM passkeys').first()
    return row.total
}

function sessionKey(env) {
    if (!env.SESSION_SECRET) throw new HttpError(503, '未配置会话密钥。')
    return crypto.subtle.importKey(
        'raw', encoder.encode(env.SESSION_SECRET),
        { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']
    )
}

function cookie(request, value, maxAge) {
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
    return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`
}

export async function createSession(request, env, method) {
    const issued = Math.floor(Date.now() / 1000)
    const payload = `${issued}.${crypto.randomUUID()}.${method}`
    const signature = await crypto.subtle.sign('HMAC', await sessionKey(env), encoder.encode(payload))
    const hex = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('')
    return cookie(request, `${payload}.${hex}`, SESSION_MAX_AGE)
}

export function clearSession(request) {
    return cookie(request, '', 0)
}

export async function getSession(request, env, count) {
    const cookies = request.headers.get('Cookie') || ''
    const match = cookies.match(/(?:^|;\s*)blueslink_session=((\d{1,12})\.([0-9a-f-]{36})\.(password|passkey))\.([0-9a-f]{64})(?:;|$)/)
    if (!match) return null
    const [, payload, issued, id, method, hex] = match
    const age = Math.floor(Date.now() / 1000) - Number(issued)
    if (age < 0 || age >= SESSION_MAX_AGE) return null
    const signature = Uint8Array.from(hex.match(/../g), byte => parseInt(byte, 16))
    if (!await crypto.subtle.verify('HMAC', await sessionKey(env), signature, encoder.encode(payload))) return null

    // 第一把密钥启用时，所有密码登录的旧会话立即失效。
    const keys = count ?? await keyCount(env)
    if (method === 'password' ? keys !== 0 || !env.ADMIN_PASSWORD : keys === 0) return null
    return { id, age, keys }
}

export async function requireAuth(request, env) {
    adminOrigin(request, env)
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) checkOrigin(request)
    const session = await getSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。')
    return session
}

export async function passwordMatches(password, expected) {
    if (typeof password !== 'string') return false
    const [actualHash, expectedHash] = await Promise.all([password, expected].map(value =>
        crypto.subtle.digest('SHA-256', encoder.encode(value))
    ))
    const actual = new Uint8Array(actualHash)
    const target = new Uint8Array(expectedHash)
    let difference = 0
    for (let i = 0; i < target.length; i++) difference |= actual[i] ^ target[i]
    return difference === 0
}
