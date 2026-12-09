// Đo D6 của App 04: tài khoản dịch vụ của app đọc được Google Sheet khách chia sẻ không.
// Chỉ in mã trạng thái, hàng tiêu đề và số dòng; không in khoá, không in dữ liệu các dòng.
//
//   node --env-file=.env scripts/do-sheet.mjs <link-hoặc-mã-Sheet> [tên-tab]
import { readFileSync } from 'node:fs'
import { createSign } from 'node:crypto'

const [link, tab = 'Đơn'] = process.argv.slice(2)
const id = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(link ?? '')?.[1] ?? link
if (!id) { console.error('Dùng: node --env-file=.env scripts/do-sheet.mjs <link Sheet> [tab]'); process.exit(2) }
const file = process.env.GSHEET_SA_FILE
if (!file) { console.error('Thiếu GSHEET_SA_FILE trong .env'); process.exit(2) }
const sa = JSON.parse(readFileSync(file, 'utf8'))

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
  iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
  aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
})}`
const jwt = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url')}`

const tr = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
})
if (!tr.ok) { console.log(`token Google ⇒ ${tr.status} ${(await tr.text()).slice(0, 160)}`); process.exit(1) }
const { access_token } = await tr.json()
console.log('token Google ⇒ 200')

const meta = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=sheets.properties.title`, { headers: { authorization: `Bearer ${access_token}` } })
const mj = await meta.json()
console.log(`tab ⇒ ${meta.status} · ${meta.ok ? mj.sheets.map((s) => s.properties.title).join(' | ') : mj.error?.message}`)
if (!meta.ok) process.exit(1)

const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(`'${tab}'!A1:Z`)}?valueRenderOption=FORMATTED_VALUE`, { headers: { authorization: `Bearer ${access_token}` } })
const j = await r.json()
if (!r.ok) { console.log(`đọc ⇒ ${r.status} · ${j.error?.message}`); process.exit(1) }
const rows = j.values ?? []
console.log(`đọc ⇒ 200 · tiêu đề: ${(rows[0] ?? []).join(' | ')} · số dòng dữ liệu: ${Math.max(rows.length - 1, 0)}`)
