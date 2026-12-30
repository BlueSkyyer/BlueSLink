import { checkOrigin, clearSession, errorResponse, jsonResponse } from '../_auth.js'

export function onRequest({ request }) {
    if (request.method !== 'POST') {
        return jsonResponse({ message: '仅支持 POST。' }, 405, { Allow: 'POST' })
    }
    try {
        checkOrigin(request)
        return jsonResponse({ authenticated: false }, 200, { 'Set-Cookie': clearSession(request) })
    } catch (error) {
        return errorResponse(error)
    }
}
