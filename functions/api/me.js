import { errorResponse, isAuthenticated, jsonResponse } from '../_auth.js'

export async function onRequest({ request, env }) {
    if (request.method !== 'GET') {
        return jsonResponse({ message: '仅支持 GET。' }, 405, { Allow: 'GET' })
    }
    try {
        return jsonResponse({ authenticated: await isAuthenticated(request, env) })
    } catch (error) {
        return errorResponse(error)
    }
}
