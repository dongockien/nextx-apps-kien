/**
 * App mẫu kiểm khung (không tính vào 10 app): thẻ trên hồ sơ khách đếm lượt mở theo công ty + ⚡ "Ghi nhận thử".
 * Dùng chung app "thu-nghiem-kien" đã tạo trên sandbox ngày 04/12. Trang cài đặt (bridge 2) kiểm đường trang trong khung.
 */

export interface MauSettings { loiChao: string }
export const MAX_LOI_CHAO = 80

export function chuanHoa(raw: unknown): MauSettings {
  const v = (raw as { loiChao?: unknown } | null)?.loiChao
  return { loiChao: typeof v === 'string' ? v.trim().slice(0, MAX_LOI_CHAO) : '' }
}
import { actionRoute, ActionError, cardRoute, pageApiRoute, pageRoute, saveSettings, settingsOf, type AppDef, type AppDeps } from '../../core/app.js'
import { card, emptyCard } from '../../core/blocks.js'
import { ngayGio } from '../../core/format.js'
import { esc, page } from '../../core/html.js'
import { first } from '../../core/store.js'

export const mau: AppDef = {
  name: 'mau',
  prefix: '/mau',
  tables: ['mau_luot', 'mau_ghi_nhan'],
  routes(r, d) {
    r.post('/mau/cards/contact', cardRoute(d, async ({ ticket, recordId }) => {
      if (!recordId) return emptyCard('Mở thẻ từ một hồ sơ khách')
      const n = await demLuot(d, ticket.ws, recordId, ticket.uid)
      const { loiChao } = await settingsOf(d, ticket.ws, chuanHoa)
      const { data } = await d.client.api(ticket.ws).GET('/api/v1/crm/contacts/{id}', { params: { path: { id: recordId } } })
      return card([
        { type: 'keyValue', items: [
          { label: 'Khách', value: data?.fullName ?? '(không đọc được)' },
          { label: 'Lượt mở thẻ ở công ty này', value: n, format: 'number' },
          { label: 'Lúc', value: ngayGio(new Date()) },
        ] },
        { type: 'text', text: loiChao || 'App mẫu kiểm khung dùng chung.', muted: !loiChao },
      ], { ttl: 0 })
    }))

    r.get('/mau/settings', pageRoute(d, async ({ ticket }) => {
      const { loiChao } = await settingsOf(d, ticket.ws, chuanHoa)
      return page('Cài đặt — Thử nghiệm khung', `
<h2>Cài đặt app mẫu</h2>
<p class="muted">Lời chào hiện trên thẻ ở hồ sơ khách. Lưu theo công ty.</p>
<label for="lc">Lời chào (tối đa ${MAX_LOI_CHAO} ký tự)</label>
<input id="lc" maxlength="${MAX_LOI_CHAO}" value="${esc(loiChao)}">
<button id="luu">Lưu</button> <span id="tb" class="muted"></span>`, `
document.getElementById('luu').onclick = async function () {
  var b = this, tb = document.getElementById('tb')
  b.setAttribute('aria-busy', 'true'); tb.textContent = ''
  try { await nxApi('/mau/settings', { loiChao: document.getElementById('lc').value }); tb.textContent = 'Đã lưu'; nxToast('Đã lưu cài đặt') }
  catch (e) { tb.textContent = e.message; tb.className = 'err' }
  finally { b.removeAttribute('aria-busy') }
}`)
    }))

    r.post('/mau/settings', pageApiRoute(d, async ({ ticket, body }) => {
      if (typeof body.loiChao !== 'string') throw new ActionError('Lời chào phải là chữ')
      if (body.loiChao.trim().length > MAX_LOI_CHAO) throw new ActionError(`Lời chào tối đa ${MAX_LOI_CHAO} ký tự`)
      const s = chuanHoa(body)
      await saveSettings(d, ticket.ws, s)
      return s
    }))

    r.post('/mau/actions/ghi-nhan', actionRoute(d, async ({ ticket, inputs, key }) => {
      const contact = typeof inputs.contact === 'string' ? inputs.contact : null
      if (!contact) throw new ActionError('Thiếu khách hàng')
      await d.db.run(`INSERT INTO mau_ghi_nhan (workspace_id, idem_key, contact_id, luc) VALUES (?, ?, ?, ?)`,
        [ticket.ws, key, contact, new Date().toISOString()])
      return { contact }
    }))
  },
}

async function demLuot(d: AppDeps, ws: string, recordId: string, uid: string): Promise<number> {
  await d.db.run(
    `INSERT INTO mau_luot (workspace_id, record_id, so_lan, nguoi_xem_cuoi, luc) VALUES (?, ?, 1, ?, ?)
     ON CONFLICT (workspace_id, record_id) DO UPDATE SET so_lan = so_lan + 1, nguoi_xem_cuoi = excluded.nguoi_xem_cuoi, luc = excluded.luc`,
    [ws, recordId, uid, new Date().toISOString()],
  )
  return (await first<{ so_lan: number }>(d.db, `SELECT so_lan FROM mau_luot WHERE workspace_id = ? AND record_id = ?`, [ws, recordId]))?.so_lan ?? 0
}
