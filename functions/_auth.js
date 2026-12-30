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

async function sessionKey(env) {
    return crypto.subtle.importKey(
        'raw', encoder.encode(env.SESSION_SECRET || env.ADMIN_PASSWORD),
        { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']
    )
}

function cookie(request, value, maxAge) {
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
    return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`
}

export async function createSession(request, env) {
    const expires = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE
    const payload = `${expires}.${crypto.randomUUID()}`
    const signature = await crypto.subtle.sign('HMAC', await sessionKey(env), encoder.encode(payload))
    const hex = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('')
    return cookie(request, `${payload}.${hex}`, SESSION_MAX_AGE)
}

export function clearSession(request) {
    return cookie(request, '', 0)
}

export async function isAuthenticated(request, env) {
    if (!env.ADMIN_PASSWORD) return false
    const cookies = request.headers.get('Cookie') || ''
    const match = cookies.match(/(?:^|;\s*)blueslink_session=([0-9]{1,12}\.[0-9a-f-]{36})\.([0-9a-f]{64})(?:;|$)/)
    if (!match || Number(match[1].split('.')[0]) <= Math.floor(Date.now() / 1000)) return false

    const signature = Uint8Array.from(match[2].match(/../g), byte => parseInt(byte, 16))
    return crypto.subtle.verify('HMAC', await sessionKey(env), signature, encoder.encode(match[1]))
}

export async function requireAuth(request, env) {
    if (!await isAuthenticated(request, env)) {
        throw new HttpError(401, '请先登录。')
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) checkOrigin(request)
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
