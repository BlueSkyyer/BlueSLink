import { adminOrigin, errorResponse, getSession, jsonResponse, keyCount } from '../_auth.js'

export async function onRequest({ request, env }) {
    if (request.method !== 'GET') {
        return jsonResponse({ message: '仅支持 GET。' }, 405, { Allow: 'GET' })
    }
    try {
        adminOrigin(request, env)
        const count = await keyCount(env)
        const session = await getSession(request, env, count)
        return jsonResponse({
            authenticated: !!session,
            passkeyEnabled: count > 0,
            keyCount: session ? count : undefined
        })
    } catch (error) {
        return errorResponse(error)
    }
}
