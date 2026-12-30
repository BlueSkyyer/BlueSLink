import {
    generateAuthenticationOptions, generateRegistrationOptions,
    verifyAuthenticationResponse, verifyRegistrationResponse
} from '@simplewebauthn/server'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import { adminOrigin, createSession, errorResponse, getDatabase, HttpError, jsonResponse, keyCount, readJson, requireAuth } from '../_auth.js'

const algorithms = [-7, -257]
const timeout = 120000
const maxAge = 300

async function begin(db, url, purpose, sessionId, options, pending = null) {
    const id = crypto.randomUUID()
    await db.batch([
        db.prepare('DELETE FROM passkey_challenges WHERE expires_at <= unixepoch()'),
        db.prepare(`INSERT INTO passkey_challenges (id, purpose, session_id, challenge, pending, expires_at)
                    VALUES (?, ?, ?, ?, ?, unixepoch() + ?)`)
            .bind(id, purpose, sessionId, options.challenge, pending, maxAge)
    ])
    const secure = url.protocol === 'https:' ? '; Secure' : ''
    return jsonResponse({ options }, 200, {
        'Set-Cookie': `blueslink_ceremony=${id}; HttpOnly; SameSite=Strict; Path=/api/passkey; Max-Age=${maxAge}${secure}`
    })
}

async function consume(db, request, purpose, sessionId) {
    const id = request.headers.get('Cookie')?.match(/(?:^|;\s*)blueslink_ceremony=([a-f0-9-]{36})(?:;|$)/)?.[1]
    // 同一挑战只能消费一次，且绑定发起登记的管理员会话。
    const row = id && await db.prepare(`DELETE FROM passkey_challenges
        WHERE id = ? AND purpose = ? AND session_id = ? AND expires_at > unixepoch()
        RETURNING challenge, pending`).bind(id, purpose, sessionId).first()
    if (!row) throw new HttpError(400, '本次验证已过期，请重新开始。')
    return row
}

async function verify(verifier, args) {
    const result = await verifier(args).catch(() => null)
    if (!result?.verified) throw new HttpError(400, '通行密钥验证未通过，请重新开始。')
    return result
}

export async function onRequest({ request, env }) {
    if (request.method !== 'POST') return jsonResponse({ message: '仅支持 POST。' }, 405, { Allow: 'POST' })
    try {
        const url = adminOrigin(request, env)
        if (request.headers.get('Origin') !== url.origin) throw new HttpError(403, '请在本站完成验证。')
        const { action, response } = await readJson(request)
        const db = getDatabase(env)
        const authOptions = { rpID: url.hostname, userVerification: 'required', timeout }
        if (action === 'login-options') {
            if (!await keyCount(env)) throw new HttpError(409, '请先登录并绑定通行密钥。')
            return await begin(db, url, 'login', '', await generateAuthenticationOptions(authOptions))
        }
        if (!['register-options', 'register', 'confirm', 'login'].includes(action)) {
            throw new HttpError(400, '不支持的密钥操作。')
        }
        const session = action === 'login' ? null : await requireAuth(request, env)
        if (action === 'register-options') {
            if (session.age > maxAge) throw new HttpError(403, '为保护账户，请退出并重新登录后再添加密钥。')
            const existing = await db.prepare('SELECT id FROM passkeys').all()
            const options = await generateRegistrationOptions({
                rpName: 'BlueSLink', rpID: url.hostname, userName: 'BlueSLink 管理员',
                userID: new TextEncoder().encode('blueslink-admin'), timeout,
                supportedAlgorithmIDs: algorithms, excludeCredentials: existing.results,
                authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
            })
            return await begin(db, url, 'register', session.id, options)
        }
        if (typeof response?.id !== 'string') throw new HttpError(400, '缺少密钥凭据。')
        const challenge = await consume(db, request, action, session?.id ?? '')
        const expected = {
            response, expectedChallenge: challenge.challenge, expectedOrigin: url.origin,
            expectedRPID: url.hostname, requireUserVerification: true
        }
        if (action === 'register') {
            const result = await verify(verifyRegistrationResponse, { ...expected, supportedAlgorithmIDs: algorithms })
            const { id, publicKey, counter } = result.registrationInfo.credential
            const pending = JSON.stringify({ id, public_key: isoBase64URL.fromBuffer(publicKey), counter })
            // 先要求新密钥完成一次真正的登录验证，取消或超时都不影响原登录方式。
            const options = await generateAuthenticationOptions({ ...authOptions, allowCredentials: [{ id }] })
            return await begin(db, url, 'confirm', session.id, options, pending)
        }
        const confirming = action === 'confirm'
        const key = confirming ? JSON.parse(challenge.pending)
            : await db.prepare('SELECT id, public_key, counter FROM passkeys WHERE id = ?').bind(response.id).first()
        if (!key || key.id !== response.id) throw new HttpError(400, '请使用对应的通行密钥。')
        const { authenticationInfo } = await verify(verifyAuthenticationResponse, {
            ...expected, credential: { id: key.id, publicKey: isoBase64URL.toBuffer(key.public_key), counter: key.counter }
        })
        const counter = authenticationInfo.newCounter
        const saved = confirming
            ? await db.prepare(`INSERT OR IGNORE INTO passkeys (id, public_key, counter)
                SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM passkeys) = ?`)
                .bind(key.id, key.public_key, counter, session.keys).run()
            : await db.prepare('UPDATE passkeys SET counter = ? WHERE id = ? AND counter = ?')
                .bind(counter, key.id, key.counter).run()
        if (!saved.meta.changes) throw new HttpError(409, '密钥状态已变化，请刷新后重试。')
        const cookie = await createSession(request, env, 'passkey')
        return jsonResponse({ authenticated: true }, 200, { 'Set-Cookie': cookie })
    } catch (error) {
        return errorResponse(error)
    }
}
