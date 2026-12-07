import { describe, expect, it } from 'vitest'
import { CONTACT, envFor, testServer, validateCard, WS_A, WS_B } from './helpers.js'

type S = Awaited<ReturnType<typeof testServer>>
const cardCall = (s: S, auth?: string) =>
  s.app.request('/mau/cards/contact', {
    method: 'POST',
    headers: { ...(auth ? { authorization: auth } : {}), 'content-type': 'application/json' },
    body: JSON.stringify({ record: { type: 'crm.contact', id: CONTACT } }),
  })
const actionCall = (s: S, auth: string, key: string | null, inputs: object = { contact: CONTACT }) =>
  s.app.request('/mau/actions/ghi-nhan', {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) },
    body: JSON.stringify({ inputs, subject: { type: 'crm.contact', id: CONTACT } }),
  })

describe('app mẫu — thẻ', () => {
  it('không vé ⇒ 401; vé của app khác ⇒ 401', async () => {
    const s = await testServer()
    expect((await cardCall(s)).status).toBe(401)
    expect((await cardCall(s, `Bearer ${await s.kit.sign({}, { aud: 'nxa_khac' })}`)).status).toBe(401)
  })

  it('vé đúng ⇒ thẻ hợp lệ theo schema khối công khai, đọc tên khách bằng token của công ty', async () => {
    const s = await testServer({ contactName: 'Trần Thị B' })
    const res = await cardCall(s, `Bearer ${await s.kit.sign()}`)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(validateCard(body), JSON.stringify(validateCard.errors)).toBe(true)
    expect(JSON.stringify(body)).toContain('Trần Thị B')
  })

  it('đếm lượt tách theo công ty: cùng mã khách ở hai công ty không lẫn', async () => {
    const s = await testServer()
    for (let i = 0; i < 3; i++) await cardCall(s, `Bearer ${await s.kit.sign({ ws: WS_A })}`)
    await cardCall(s, `Bearer ${await s.kit.sign({ ws: WS_B })}`)
    const rows = await s.db.all<{ workspace_id: string; so_lan: number }>(`SELECT workspace_id, so_lan FROM mau_luot ORDER BY workspace_id`)
    expect(rows).toEqual([{ workspace_id: WS_A, so_lan: 3 }, { workspace_id: WS_B, so_lan: 1 }])
  })

  it('NextX lỗi ⇒ vẫn trả 200 với thẻ lỗi hợp lệ (không để NextX thấy 5xx)', async () => {
    const s = await testServer({ failContacts: true })
    const res = await cardCall(s, `Bearer ${await s.kit.sign()}`)
    // SDK không ném khi 5xx (lỗi nằm trong `error`) ⇒ thẻ vẫn hiện, tên ghi "(không đọc được)".
    expect(res.status).toBe(200)
    expect(validateCard(await res.json())).toBe(true)
  })
})

describe('app mẫu — ⚡ hành động chống trùng', () => {
  it('cùng Idempotency-Key gọi 2 lần ⇒ ghi 1 dòng, lần 2 trả kết quả cũ', async () => {
    const s = await testServer()
    const auth = `Bearer ${await s.kit.sign()}`
    const r1 = await (await actionCall(s, auth, 'run-42')).json()
    const r2 = await (await actionCall(s, auth, 'run-42')).json()
    expect(r1).toMatchObject({ ok: true, replay: false })
    expect(r2).toMatchObject({ ok: true, replay: true, result: { contact: CONTACT } })
    expect(await s.db.all('SELECT * FROM mau_ghi_nhan')).toHaveLength(1)
  })

  it('cùng khoá ở hai công ty ⇒ mỗi công ty một lần (khoá không lẫn giữa công ty)', async () => {
    const s = await testServer()
    await actionCall(s, `Bearer ${await s.kit.sign({ ws: WS_A })}`, 'run-1')
    await actionCall(s, `Bearer ${await s.kit.sign({ ws: WS_B })}`, 'run-1')
    expect(await s.db.all('SELECT * FROM mau_ghi_nhan')).toHaveLength(2)
  })

  it('thiếu khoá ⇒ 400; dữ liệu sai ⇒ 422 kèm error.message; không vé ⇒ 401', async () => {
    const s = await testServer()
    const auth = `Bearer ${await s.kit.sign()}`
    expect((await actionCall(s, auth, null)).status).toBe(400)
    const bad = await actionCall(s, auth, 'run-x', {})
    expect(bad.status).toBe(422)
    expect(await bad.json()).toEqual({ error: { message: 'Thiếu khách hàng' } })
    expect((await actionCall(s, 'Bearer rac', 'run-y')).status).toBe(401)
    // Lỗi dữ liệu không để lại dấu chống trùng ⇒ sửa rồi chạy lại được.
    expect((await actionCall(s, auth, 'run-x')).status).toBe(200)
  })
})

describe('máy chủ', () => {
  it('app thiếu khoá bị bỏ qua, /health liệt kê app đang bật', async () => {
    const s = await testServer({ env: envFor('mau') })
    expect(await (await s.app.request('/health')).json()).toMatchObject({ ok: true, apps: ['mau'] })
    const t = await testServer()
    expect(await (await t.app.request('/health')).json()).toMatchObject({ ok: true, apps: ['mau', 'bao-slack'] })
  })
})
