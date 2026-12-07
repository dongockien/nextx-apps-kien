/**
 * App mẫu kiểm khung (không tính vào 10 app): thẻ trên hồ sơ khách đếm lượt mở theo công ty + ⚡ "Ghi nhận thử".
 * Dùng chung app "thu-nghiem-kien" đã tạo trên sandbox ngày 04/12.
 */
import { actionRoute, ActionError, cardRoute, type AppDef, type AppDeps } from '../../core/app.js'
import { card, emptyCard } from '../../core/blocks.js'
import { ngayGio } from '../../core/format.js'
import { first } from '../../core/store.js'

export const mau: AppDef = {
  name: 'mau',
  prefix: '/mau',
  tables: ['mau_luot', 'mau_ghi_nhan'],
  routes(r, d) {
    r.post('/mau/cards/contact', cardRoute(d, async ({ ticket, recordId }) => {
      if (!recordId) return emptyCard('Mở thẻ từ một hồ sơ khách')
      const n = await demLuot(d, ticket.ws, recordId, ticket.uid)
      const { data } = await d.client.api(ticket.ws).GET('/api/v1/crm/contacts/{id}', { params: { path: { id: recordId } } })
      return card([
        { type: 'keyValue', items: [
          { label: 'Khách', value: data?.fullName ?? '(không đọc được)' },
          { label: 'Lượt mở thẻ ở công ty này', value: n, format: 'number' },
          { label: 'Lúc', value: ngayGio(new Date()) },
        ] },
        { type: 'text', text: 'App mẫu kiểm khung dùng chung.', muted: true },
      ], { ttl: 0 })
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
