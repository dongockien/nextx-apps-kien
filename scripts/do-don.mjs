// Đo D1–D7 của App 04 bằng token app (chỉ sandbox). In giá trị danh mục (chi nhánh, nguồn, hàng) — không in dữ liệu khách, không in token.
//   node --env-file=.env scripts/do-don.mjs <workspace_id> <danh-muc|tao <tệp.json>|xem <externalOrderId>|don <id>>
import { readFileSync } from 'node:fs'
const [ws, cmd, arg] = process.argv.slice(2)
const api = process.env.NEXTX_API_URL || 'https://api-dev.nextx.vn'
if (!/api-dev\./.test(api)) { console.error('Chỉ sandbox'); process.exit(2) }
const tr = await fetch(`${api}/api/v1/iam/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'client_credentials', client_id: process.env.DON_SHEET_CLIENT_ID, client_secret: process.env.DON_SHEET_CLIENT_SECRET, workspace_id: ws }) })
if (!tr.ok) { console.log('token ⇒', tr.status); process.exit(1) }
const { access_token: t, scope } = await tr.json()
console.log('token ⇒ 200 · scope:', scope)
const go = async (m, p, body) => {
  const r = await fetch(api + p, { method: m, headers: { authorization: `Bearer ${t}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) })
  let j = null; try { j = JSON.parse(await r.text()) } catch {}
  return [r.status, j]
}
const items = (j) => j?.data?.items ?? j?.items ?? j?.data ?? []
const loi = (j) => JSON.stringify({ code: j?.code ?? j?.error?.code ?? j?.type, title: j?.title, detail: j?.detail ?? j?.message ?? j?.error?.message, errors: j?.errors }).slice(0, 400)
if (cmd === 'danh-muc') {
  let [s, j] = await go('GET', '/api/v1/sales/open/branches')
  console.log('D2 branches ⇒', s, s < 300 ? items(j).map((b) => `${b.name}${b.isDefault ? ' (mặc định)' : ''}`).join(' | ') : loi(j))
  ;[s, j] = await go('GET', '/api/v1/sales/open/sources')
  console.log('D2 sources ⇒', s, s < 300 ? items(j).map((b) => `${b.code}=${b.name}`).join(' | ') : loi(j))
  ;[s, j] = await go('GET', '/api/v1/sales/open/products?pageSize=8&status=ACTIVE')
  console.log('D7 products ⇒', s, s < 300 ? items(j).map((p) => `${p.code} · ${p.name} · ${p.price}`).join('\n   ') : loi(j))
} else if (cmd === 'tao') {
  const body = JSON.parse(readFileSync(arg, 'utf8'))
  const [s, j] = await go('POST', '/api/v1/sales/open/orders', body)
  const d = j?.data ?? j
  console.log('D1 tạo ⇒', s, s < 300 ? JSON.stringify({ id: d?.id ?? d?.orderId, code: d?.code ?? d?.orderCode, idempotentReplay: d?.idempotentReplay ?? j?.idempotentReplay, keys: Object.keys(d ?? {}) }) : loi(j))
} else if (cmd === 'xem') {
  const [s, j] = await go('GET', `/api/v1/sales/open/orders/${encodeURIComponent(arg)}`)
  console.log('xem ⇒', s, s < 300 ? Object.keys(j?.data ?? j).join(',') : loi(j))
} else if (cmd === 'don') {
  const [s, j] = await go('GET', `/api/v1/sales/orders/${encodeURIComponent(arg)}`)
  const d = j?.data ?? j
  console.log('D5 đơn ⇒', s, s < 300 ? JSON.stringify({ code: d.code, externalOrderId: d.externalOrderId, sourceCode: d.sourceCode, status: d.status, items: (d.items ?? []).length, total: d.totalAmount ?? d.total }) : loi(j))
}
