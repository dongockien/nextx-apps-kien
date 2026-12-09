// Đo bằng TOKEN APP (client_credentials theo công ty) một đường API trước khi viết mã — bước 1 của quy trình mỗi app.
// Chỉ in mã trạng thái, tên trường và câu lỗi; không in token, không in giá trị dữ liệu khách.
//
//   node --env-file=.env scripts/do-quyen.mjs <APP_PREFIX> <workspace_id> <METHOD> <đường> [tệp-thân.json]
//   vd: node --env-file=.env scripts/do-quyen.mjs JIRA_TICKET 01a2… GET /api/v1/comm/conversations?pageSize=1
import { readFileSync } from 'node:fs'

const [prefix, ws, method, path, bodyFile] = process.argv.slice(2)
if (!path) { console.error('Cách dùng: node --env-file=.env scripts/do-quyen.mjs <APP_PREFIX> <workspace_id> <METHOD> <đường> [thân.json]'); process.exit(2) }
const api = process.env.NEXTX_API_URL || 'https://api-dev.nextx.vn'
if (!/api-dev\./.test(api)) { console.error('Chỉ đo trên sandbox (api-dev).'); process.exit(2) }
const id = process.env[`${prefix}_CLIENT_ID`], secret = process.env[`${prefix}_CLIENT_SECRET`]
if (!id || !secret) { console.error(`Thiếu ${prefix}_CLIENT_ID / _CLIENT_SECRET trong .env`); process.exit(2) }

const tr = await fetch(`${api}/api/v1/iam/oauth2/token`, {
  method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, workspace_id: ws }),
})
if (!tr.ok) { console.log(`token ⇒ ${tr.status} (công ty chưa cài app, hoặc sai khoá)`); process.exit(1) }
const { access_token: token, scope } = await tr.json()
console.log(`token ⇒ 200 · scope: ${scope ?? '(không trả)'}`)

const res = await fetch(`${api}${path}`, {
  method, headers: { authorization: `Bearer ${token}`, ...(bodyFile ? { 'content-type': 'application/json' } : {}) },
  body: bodyFile ? readFileSync(bodyFile, 'utf8') : undefined,
})
const text = await res.text()
let shape = ''
try {
  const j = JSON.parse(text)
  const o = j?.data ?? j
  const first = Array.isArray(o) ? o[0] : Array.isArray(o?.items) ? o.items[0] : o
  shape = first && typeof first === 'object' ? `trường: ${Object.keys(first).join(', ')}` : ''
  if (!res.ok) shape = `lỗi: ${j?.title ?? ''} ${j?.detail ?? j?.message ?? j?.error?.message ?? ''}`.trim()
} catch { shape = text.slice(0, 120) }
console.log(`${method} ${path.split('?')[0]} ⇒ ${res.status} · ${shape}`)
