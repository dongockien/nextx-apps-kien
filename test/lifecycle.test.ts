import { describe, expect, it } from 'vitest'
import { CONTACT, signedWebhook, testServer, WS_A, WS_B } from './helpers.js'

const post = (s: Awaited<ReturnType<typeof testServer>>, w: ReturnType<typeof signedWebhook>) =>
  s.app.request('/mau/webhooks', { method: 'POST', body: w.raw, headers: w.headers })

describe('webhook vòng đời', () => {
  it('chữ ký sai ⇒ 401, không ghi gì', async () => {
    const s = await testServer()
    const w = signedWebhook({ id: 'evt_1', type: 'app.installed', workspace_id: WS_A, data: { object: {} } })
    const res = await s.app.request('/mau/webhooks', { method: 'POST', body: w.raw, headers: { ...w.headers, 'webhook-signature': 'v1,AAAA' } })
    expect(res.status).toBe(401)
    expect(await s.db.all('SELECT * FROM installs')).toEqual([])
  })

  it('xác minh URL ⇒ trả lại challenge', async () => {
    const s = await testServer()
    const res = await post(s, signedWebhook({ id: 'evt_v', type: 'endpoint.verification', challenge: 'abc123', data: { object: {} } }))
    expect(await res.json()).toEqual({ challenge: 'abc123' })
  })

  it('cài ⇒ có sổ cài; giao lại cùng id ⇒ bỏ qua; gỡ ⇒ đánh dấu removed_at', async () => {
    const s = await testServer()
    const ev = signedWebhook({ id: 'evt_2', type: 'app.installed', workspace_id: WS_A, data: { object: {} } })
    expect((await post(s, ev)).status).toBe(200)
    expect(await (await post(s, ev)).json()).toEqual({ duplicate: true })
    expect(await s.db.all(`SELECT app, workspace_id, removed_at FROM installs`)).toEqual([{ app: 'mau', workspace_id: WS_A, removed_at: null }])
    await post(s, signedWebhook({ id: 'evt_3', type: 'app.uninstalled', workspace_id: WS_A, data: { object: {} } }))
    expect((await s.db.all<{ removed_at: string | null }>(`SELECT removed_at FROM installs`))[0]!.removed_at).not.toBeNull()
  })

  it('yêu cầu xoá dữ liệu của công ty A ⇒ chỉ xoá dữ liệu A, B còn nguyên', async () => {
    const s = await testServer()
    for (const ws of [WS_A, WS_B]) {
      await post(s, signedWebhook({ id: `inst_${ws}`, type: 'app.installed', workspace_id: ws, data: { object: {} } }))
      const t = await s.kit.sign({ ws })
      await s.app.request('/mau/cards/contact', { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: JSON.stringify({ record: { id: CONTACT } }) })
      await s.app.request('/mau/actions/ghi-nhan', { method: 'POST', headers: { authorization: `Bearer ${t}`, 'idempotency-key': `k-${ws}`, 'content-type': 'application/json' }, body: JSON.stringify({ inputs: { contact: CONTACT } }) })
    }
    const count = async (ws: string) => {
      const q = async (sql: string) => (await s.db.all<{ n: number }>(sql, [ws]))[0]!.n
      return [
        await q('SELECT count(*) AS n FROM mau_luot WHERE workspace_id = ?'),
        await q('SELECT count(*) AS n FROM mau_ghi_nhan WHERE workspace_id = ?'),
        await q('SELECT count(*) AS n FROM idem WHERE workspace_id = ?'),
        await q('SELECT count(*) AS n FROM installs WHERE workspace_id = ?'),
      ]
    }
    expect(await count(WS_A)).toEqual([1, 1, 1, 1])
    await post(s, signedWebhook({ id: 'erase_a', type: 'app.data_erasure_requested', workspace_id: WS_A, data: { object: {} } }))
    expect(await count(WS_A)).toEqual([0, 0, 0, 0])
    expect(await count(WS_B)).toEqual([1, 1, 1, 1])
  })

  it('nhật ký không chứa khoá webhook', async () => {
    const s = await testServer()
    const w = signedWebhook({ id: 'evt_x', type: 'app.installed', workspace_id: WS_A, data: { object: {} } })
    await s.app.request('/mau/webhooks', { method: 'POST', body: w.raw, headers: { ...w.headers, 'webhook-signature': 'v1,AAAA' } })
    expect(s.lines.join('\n')).not.toMatch(/whsec_[A-Za-z0-9]/)
  })
})
