import { renderSVG } from 'uqr'
import page404 from './404.html'
import { getDatabase } from './_auth.js'
import { formatTime, linkCategory } from './_links.js'

const MOBILE_USER_AGENT = /Android|iPhone|iPad|iPod|Mobile|Windows Phone|webOS/i
const drives = { baidu: '百度网盘', quark: '夸克网盘' }

function renderCloudDriveGuide(url, category) {
    const name = drives[category]
    const qr = renderSVG(url, { border: 4, pixelSize: 1, ecc: 'L', boostEcc: true })
    return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="robots" content="noindex,nofollow">
  <link rel="icon" href="/asset/img/blueslink-logo.svg" type="image/svg+xml">
  <title>BlueSLink · 资源分享</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f3f7fd; --paper: #fff; --ink: #142c4a; --muted: #506580;
      --line: #dae5f0; --accent: #1559c2; --glow: #dce9ff;
      font-family: system-ui, -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif;
    }
    .baidu { --accent: #036b96; --glow: #d4f1ff; }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0c1422; --paper: #142136; --ink: #edf5ff; --muted: #b2c6df;
        --line: #2c425f; --accent: #91baff; --glow: #1b3659;
      }
      .baidu { --accent: #7cdbff; --glow: #123b51; }
    }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; min-height: 100svh; display: grid; place-items: center; padding: 28px 16px; color: var(--ink); background: radial-gradient(ellipse at 50% 10%,var(--glow),transparent 42rem),var(--bg); }
    .page { width: min(100%,460px); text-align: center; }
    .brand,.drive { display: inline-flex; align-items: center; gap: 10px; font-weight: 750; }
    .brand { margin-bottom: 24px; font-size: 20px; letter-spacing: -.045em; }
    .brand img { width: 38px; border-radius: 12px; box-shadow: 0 6px 15px #206ed42b; }
    main { padding: 34px clamp(16px,5vw,36px) 38px; border: 1px solid var(--line); border-radius: 26px; background: var(--paper); box-shadow: 0 24px 70px #071b3914; }
    .drive { font-size: 15px; color: var(--accent); background: var(--glow); border-radius: 99px; padding: 6px 16px 6px 6px; }
    .drive img { width: 32px; height: 32px; border-radius: 10px; }
    h1 { margin: 22px 0 10px; font-size: clamp(20px,5vw,26px); letter-spacing: -.03em; line-height: 1.4; }
    p { margin: 0 auto 26px; font-size: 14px; color: var(--muted); line-height: 1.8; text-wrap: balance; }
    strong { color: var(--accent); white-space: nowrap; }
    .qr { width: min(100%,254px); margin: auto; padding: 6px; border-radius: 20px; background: #fff; border: 1px solid var(--line); box-shadow: 0 0 0 6px var(--glow); }
    .qr svg { width: 100%; height: auto; display: block; shape-rendering: crispEdges; }
  </style>
</head>
<body class="${category}">
  <div class="page">
    <div class="brand"><img src="/asset/img/blueslink-logo.svg" alt="">BlueSLink</div>
    <main>
      <div class="drive"><img src="/asset/img/${category}-pan.jpg" alt="">${name}</div>
      <h1>此资源仅允许手机端查看</h1>
      <p>请打开手机上的 <strong>${name} APP</strong> 扫描下方二维码</p>
      <div class="qr" role="img" aria-label="${name}分享二维码">${qr}</div>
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
        return new Response('<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="color-scheme" content="light dark"><title>BlueSLink · 短链已停用</title><h1>此短链已停用</h1></html>', {
            status: 410, headers: htmlHeaders
        })
    }

    const { url } = link
    const userAgent = request.headers.get('user-agent')
    const clientIP = request.headers.get('x-forwarded-for') || request.headers.get('clientIP')
    const referer = request.headers.get('referer')
    try {
        if (!['http:', 'https:'].includes(new URL(url).protocol)) throw new Error('Invalid URL protocol')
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

    const category = linkCategory(url)
    if (category !== 'other' && !MOBILE_USER_AGENT.test(userAgent || '')) {
        return new Response(renderCloudDriveGuide(url, category), {
            status: 200, headers: { ...htmlHeaders, vary: 'User-Agent', 'referrer-policy': 'no-referrer' }
        })
    }
    return new Response(null, {
        status: 302,
        headers: { location: url, 'cache-control': 'no-store', vary: 'User-Agent' }
    })
}
