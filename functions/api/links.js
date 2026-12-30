import { errorResponse, getDatabase, HttpError, jsonResponse, readJson, requireAuth } from '../_auth.js'
import { createLink, LINK_FIELDS } from '../_links.js'

export async function onRequest({ request, env }) {
    try {
        await requireAuth(request, env)
        if (request.method === 'GET') {
            const params = new URL(request.url).searchParams
            const search = (params.get('search') || '').trim()
            const status = params.get('status')
            if (status !== null && !['', 'all', '0', '1'].includes(status)) {
                throw new HttpError(400, '状态筛选必须为 0、1 或 all。')
            }
            const filter = status === '0' || status === '1' ? Number(status) : null
            const db = getDatabase(env)
            const [list, totals] = await db.batch([
                db.prepare(`
                    SELECT ${LINK_FIELDS}
                    FROM links l
                    WHERE (? IS NULL OR l.status = ?)
                      AND (? = '' OR instr(lower(l.url), lower(?)) > 0 OR instr(lower(l.slug), lower(?)) > 0)
                    ORDER BY l.id DESC
                `).bind(filter, filter, search, search, search),
                db.prepare(`
                    SELECT COUNT(*) AS total, COUNT(CASE WHEN status = 1 THEN 1 END) AS active,
                        (SELECT COUNT(*) FROM logs WHERE EXISTS (SELECT 1 FROM links WHERE links.slug = logs.slug)) AS clicks
                    FROM links
                `)
            ])
            return jsonResponse({ links: list.results, stats: totals.results[0] })
        }
        if (request.method === 'POST') {
            const result = await createLink(getDatabase(env), request, await readJson(request))
            return jsonResponse(result, result.created ? 201 : 200)
        }
        return jsonResponse({ message: '仅支持 GET 和 POST。' }, 405, { Allow: 'GET, POST' })
    } catch (error) {
        return errorResponse(error)
    }
}
