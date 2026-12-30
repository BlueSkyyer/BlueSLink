import { errorResponse, getDatabase, jsonResponse, readJson, requireAuth } from './_auth.js'
import { createLink } from './_links.js'

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400'
}

export async function onRequest({ request, env }) {
    // 预检不包含会话 Cookie，也不会创建短链。
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
    try {
        await requireAuth(request, env)
        if (request.method !== 'POST') {
            return jsonResponse({ message: '仅支持 POST。' }, 405, { ...corsHeaders, Allow: 'POST, OPTIONS' })
        }
        const result = await createLink(getDatabase(env), request, await readJson(request))
        return jsonResponse(result, 200, corsHeaders)
    } catch (error) {
        return errorResponse(error, corsHeaders)
    }
}
