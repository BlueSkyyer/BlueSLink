import { checkOrigin, createSession, errorResponse, HttpError, jsonResponse, passwordMatches, readJson } from '../_auth.js'

export async function onRequest({ request, env }) {
    if (request.method !== 'POST') {
        return jsonResponse({ message: '仅支持 POST。' }, 405, { Allow: 'POST' })
    }
    try {
        if (!env.ADMIN_PASSWORD) throw new HttpError(503, '未配置管理员密码 ADMIN_PASSWORD。')
        checkOrigin(request)
        const { password } = await readJson(request)
        if (!await passwordMatches(password, env.ADMIN_PASSWORD)) throw new HttpError(401, '管理员密码错误。')
        const session = await createSession(request, env)
        return jsonResponse({ authenticated: true }, 200, { 'Set-Cookie': session })
    } catch (error) {
        return errorResponse(error)
    }
}
