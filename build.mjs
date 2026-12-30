import { copyFileSync, cpSync, mkdirSync } from 'node:fs'

// 只发布界面和静态资源，不把配置、数据库脚本或依赖目录作为网站根目录。
mkdirSync('dist', { recursive: true })
copyFileSync(new URL('./index.html', import.meta.url), 'dist/index.html')
cpSync(new URL('./asset', import.meta.url), 'dist/asset', { recursive: true })
copyFileSync(new URL('./node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js', import.meta.url), 'dist/asset/js/passkey.js')
