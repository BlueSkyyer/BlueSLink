import page404 from './404.html'
import { getDatabase } from './_auth.js'
import { formatTime } from './_links.js'

const MOBILE_USER_AGENT = /Android|iPhone|iPad|iPod|Mobile|Windows Phone|webOS/i

function isMobileUserAgent(userAgent) {
    return MOBILE_USER_AGENT.test(userAgent || '')
}

function getCloudDrive(url) {
    const hostname = new URL(url).hostname.toLowerCase()

    if (hostname === 'pan.baidu.com' || hostname.endsWith('.pan.baidu.com')) {
        return {
            name: '百度网盘',
            icon: '/asset/img/baidu-pan.jpg',
            color: '#70c9e8'
        }
    }

    if (hostname === 'pan.quark.cn' || hostname.endsWith('.pan.quark.cn')) {
        return {
            name: '夸克网盘',
            icon: '/asset/img/quark-pan.jpg',
            color: '#4388e8'
        }
    }

    return null
}

function escapeHtml(value) {
    return value.replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[character]))
}

function renderCloudDriveGuide(url, drive) {
    const safeUrl = escapeHtml(url)
    const safeName = escapeHtml(drive.name)
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=12&data=${encodeURIComponent(url)}`

    return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex,nofollow">
  <title>请使用手机打开 - BlueSLink</title>
  <style>
    :root { color-scheme: light; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    * { box-sizing: border-box; }
    body { min-height: 100vh; margin: 0; padding: 32px 20px; color: #26364a; background: linear-gradient(160deg, #f3f8ff 0%, #fff 54%, #eef5ff 100%); }
    .page { width: min(100%, 460px); margin: 0 auto; }
    .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 28px; color: #3174df; font-weight: 750; letter-spacing: -.03em; }
    .brand img { width: 38px; height: 38px; border-radius: 12px; box-shadow: 0 8px 22px #3478ef30; }
    .card { padding: 30px 24px 24px; border: 1px solid #dce8f8; border-radius: 24px; background: #ffffffed; box-shadow: 0 18px 55px #477dc51a; text-align: center; }
    .drive { display: inline-flex; align-items: center; gap: 9px; padding: 6px 12px 6px 6px; border-radius: 999px; background: #f3f7fc; font-size: 15px; font-weight: 700; color: ${drive.color}; }
    .drive img { width: 32px; height: 32px; border-radius: 9px; object-fit: cover; }
    h1 { margin: 20px 0 8px; color: #20334b; font-size: 26px; line-height: 1.3; }
    .description { margin: 0 auto 22px; color: #718096; font-size: 14px; line-height: 1.7; }
    .qr-box { display: inline-flex; padding: 12px; border: 1px solid #e5edf8; border-radius: 18px; background: #fff; box-shadow: 0 10px 24px #4677ad14; }
    .qr-box img { display: block; width: 220px; height: 220px; }
    .scan { margin: 18px 0 0; color: ${drive.color}; font-size: 16px; font-weight: 700; }
    .original { margin: 18px 0 0; padding: 11px 13px; border-radius: 10px; background: #f5f8fc; color: #718096; font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; text-align: left; }
    .original strong { display: block; margin-bottom: 4px; color: #52667e; font-size: 12px; }
    .original a { color: #3979d9; text-decoration: none; }
    .continue { display: inline-block; margin-top: 18px; color: #8a9aae; font-size: 12px; text-decoration: none; }
    .continue:hover { color: #3979d9; text-decoration: underline; }
    .note { margin: 18px 0 0; color: #9aa9ba; font-size: 12px; }
  </style>
</head>
<body>
  <div class="page">
    <div class="brand"><img src="/asset/img/blueslink-logo.svg" alt="BlueSLink"><span>BlueSLink</span></div>
    <main class="card">
      <div class="drive"><img src="${drive.icon}" alt="${safeName}图标"><span>${safeName}</span></div>
      <h1>请使用手机打开分享链接</h1>
      <p class="description">电脑端不直接打开网盘分享页，请打开手机上的 ${safeName} APP 扫描下方二维码。</p>
      <div class="qr-box"><img src="${qrUrl}" alt="${safeName}分享链接二维码"></div>
      <p class="scan">使用 ${safeName} APP 扫码打开</p>
      <div class="original"><strong>原始分享链接</strong><a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeUrl}</a></div>
      <a class="continue" href="${safeUrl}" target="_blank" rel="noopener noreferrer">仍要在当前设备打开</a>
      <p class="note">手机扫码后即可转存文件</p>
    </main>
  </div>
</body>
</html>`
}

export async function onRequestGet({ request, env, params }) {
    const slug = params.id
    let db, link
    try {
        db = getDatabase(env)
        link = await db.prepare('SELECT url, status FROM links WHERE slug = ? ORDER BY id LIMIT 1').bind(slug).first()
    } catch {
        return new Response('短链服务暂不可用。', {
            status: 503, headers: { 'content-type': 'text/plain;charset=UTF-8', 'cache-control': 'no-store' }
        })
    }

    const htmlHeaders = { 'content-type': 'text/html;charset=UTF-8', 'cache-control': 'no-store' }
    if (!link) return new Response(page404, { status: 404, headers: htmlHeaders })
    if (link.status === 0) {
        return new Response('<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><title>短链已停用</title><h1>此短链已停用</h1></html>', {
            status: 410, headers: htmlHeaders
        })
    }

    const { url } = link
    const userAgent = request.headers.get('user-agent')
    const clientIP = request.headers.get('x-forwarded-for') || request.headers.get('clientIP')
    const referer = request.headers.get('referer')
    let drive
    try {
        if (!['http:', 'https:'].includes(new URL(url).protocol)) throw new Error('Invalid URL protocol')
        drive = getCloudDrive(url)
    } catch {
        return new Response(page404, { status: 404, headers: htmlHeaders })
    }

    try {
        await db.prepare(`INSERT INTO logs (url, slug, ip, referer, ua, create_time)
            SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM links WHERE slug = ? AND status IS NOT 0)`)
            .bind(url, slug, clientIP, referer, userAgent, formatTime(), slug).run()
    } catch {
        // 统计写入失败不影响公开访问。
    }

    if (drive && !isMobileUserAgent(userAgent)) {
        return new Response(renderCloudDriveGuide(url, drive), {
            status: 200, headers: { ...htmlHeaders, vary: 'User-Agent' }
        })
    }

    return new Response(null, {
        status: 302,
        headers: { location: url, 'cache-control': 'no-store', vary: 'User-Agent' }
    })
}