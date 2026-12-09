import { describe, expect, it } from 'vitest'
import { baoSlack, laVip, chuanHoa, tinSlack } from '../src/apps/bao-slack/index.js'
import { CONTACT, envFor, kiemScript, signedWebhook, testServer, WS_A, WS_B, type FakeOpts } from './helpers.js'

type S = Awaited<ReturnType<typeof testServer>>
const SLACK = 'https://hooks.slack.com/services/T000/B000/abcdEFGH1234'
const CONV = 'c0000000-0000-0000-0000-000000000001'

const luu = async (s: S, body: object, ws = WS_A) =>
  s.app.request('/bs/settings', {
    method: 'POST',
    headers: { authorization: `Bearer ${await s.kit.sign({ ws, surface: 'settings.app' })}`, 'content-type': 'application/json' },
    body: JSON.stringify({ gianCachPhut: 10, theVip: 'VIP', ...body }),
  })

let seq = 0
const tin = (o: { ws?: string; conv?: string; text?: string; contact?: string | null; direction?: string; id?: string } = {}) => {
  const id = o.id ?? `evt_${++seq}`
  return signedWebhook({
    id, type: 'message.received', api_version: 'v1', created_at: new Date().toISOString(), workspace_id: o.ws ?? WS_A,
    data: { object: {
      messageId: `msg_${id}`, conversationId: o.conv ?? CONV, crmContactId: o.contact === undefined ? CONTACT : o.contact,
      channel: 'ZaloOa', channelName: 'Zalo OA Bán hàng', direction: o.direction ?? 'In', text: o.text ?? 'Shop ơi còn hàng không?',
      sentAt: '2026-12-07T09:00:00+07:00', sender: { name: 'Chị Lan', type: 'customer' },
    } },
  })
}
const giao = (s: S, w: ReturnType<typeof signedWebhook>) => s.app.request('/bs/webhooks', { method: 'POST', headers: w.headers, body: w.raw })
const slackCalls = (s: S) => s.nx.calls.filter((c) => c.url.startsWith('https://hooks.slack.com/'))
const nhatKy = (s: S) => s.db.all<{ workspace_id: string; ket_qua: string }>(`SELECT workspace_id, ket_qua FROM bao_slack_nhat_ky ORDER BY luc, rowid`)

async function daNoi(o: FakeOpts = {}, settings: object = {}) {
  const s = await testServer({ contactTags: ['VIP'], contactName: 'Lê Thị Lan', ...o })
  expect((await luu(s, { slackUrl: SLACK, ...settings })).status).toBe(200)
  return s
}

describe('App 03 — luật VIP và tin Slack', () => {
  it('VIP theo thẻ (không phân biệt hoa thường) hoặc theo hạng', () => {
    const s = chuanHoa({ theVip: 'vip, Khách sỉ', hangVip: 'Gold' })
    expect(laVip({ tags: [{ name: 'VIP' }] }, s)).toBe(true)
    expect(laVip({ tags: [{ name: ' khách SỈ ' }] }, s)).toBe(true)
    expect(laVip({ tier: 'gold' }, s)).toBe(true)
    expect(laVip({ tags: [{ name: 'Mới' }], tier: 'Silver' }, s)).toBe(false)
    expect(laVip({ tags: null, tier: null }, s)).toBe(false)
  })

  it('mặc định: thẻ "VIP", giãn cách 10 phút, kèm nội dung', () => {
    expect(chuanHoa({})).toMatchObject({ slackEnc: null, theVip: ['VIP'], hangVip: [], gianCachPhut: 10, kemNoiDung: true })
  })

  it('tin Slack thoát ký tự điều khiển, nội dung đặt trong trích dẫn', () => {
    const t = tinSlack({ ten: 'A <@here> & B', kenh: 'Zalo', noiDung: 'dòng 1\n<!channel>', luc: '09:00 07/12/2026' })
    expect(t.text).not.toContain('<@here>')
    expect(t.text).not.toContain('<!channel>')
    expect(t.text).toContain('A &lt;@here&gt; &amp; B')
    expect(t.text).toContain('>dòng 1\n>&lt;!channel&gt;')
  })
})

describe('App 03 — trang cài đặt', () => {
  it('không vé ⇒ trang khởi động bridge; có vé ⇒ biểu mẫu với thẻ VIP mặc định', async () => {
    const s = await testServer()
    expect(await (await s.app.request('/bs/settings')).text()).toContain('getSessionToken')
    const res = await s.app.request('/bs/settings', { headers: { 'x-nextx-session': await s.kit.sign({ surface: 'settings.app' }) } })
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('value="VIP"')
  })

  it('lưu: URL lạ, giãn cách sai, không có luật VIP ⇒ 422; không vé ⇒ 401', async () => {
    const s = await testServer()
    expect((await luu(s, { slackUrl: 'https://evil.example.com/hook' })).status).toBe(422)
    expect((await luu(s, { slackUrl: SLACK, gianCachPhut: -1 })).status).toBe(422)
    expect((await luu(s, { slackUrl: SLACK, theVip: ' , ', hangVip: '' })).status).toBe(422)
    const r = await s.app.request('/bs/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(r.status).toBe(401)
  })

  it('URL Slack lưu dạng mã hoá, trang chỉ hiện 4 ký tự cuối; để trống khi lưu lại ⇒ giữ URL cũ', async () => {
    const s = await testServer()
    const r = await luu(s, { slackUrl: SLACK })
    expect(await r.json()).toMatchObject({ ok: true, result: { slackCuoi: '1234', theVip: ['VIP'] } })
    const raw = JSON.stringify(await s.db.all('SELECT settings FROM installs'))
    expect(raw).not.toContain('hooks.slack.com')
    await luu(s, { slackUrl: '', theVip: 'VIP, Sỉ' })
    const html = await (await s.app.request('/bs/settings', { headers: { 'x-nextx-session': await s.kit.sign({ surface: 'settings.app' }) } })).text()
    expect(html).toContain('…1234')
    expect(html).not.toContain('abcdEFGH')
    expect(html).toContain('value="VIP, Sỉ"')
  })

  it('gửi tin thử: đúng URL ⇒ Slack nhận; Slack từ chối ⇒ 422 kèm câu hướng dẫn', async () => {
    const s = await daNoi()
    const auth = `Bearer ${await s.kit.sign({ surface: 'settings.app' })}`
    const ok = await s.app.request('/bs/test', { method: 'POST', headers: { authorization: auth }, body: '{}' })
    expect(ok.status).toBe(200)
    expect(slackCalls(s)).toHaveLength(1)
    expect(slackCalls(s)[0]!.url).toBe(SLACK)

    const t = await daNoi({ slackStatus: 404 })
    const bad = await t.app.request('/bs/test', { method: 'POST', headers: { authorization: `Bearer ${await t.kit.sign({ surface: 'settings.app' })}` }, body: '{}' })
    expect(bad.status).toBe(422)
    expect((await bad.json()).error.message).toContain('tạo lại Incoming Webhook')
  })
})

describe('App 03 — webhook message.received', () => {
  it('khách VIP nhắn ⇒ một tin Slack có tên, kênh, nội dung; nhật ký không lưu nội dung', async () => {
    const s = await daNoi()
    const res = await giao(s, tin({ text: 'Shop ơi còn hàng không?' }))
    expect(res.status).toBe(200)
    const calls = slackCalls(s)
    expect(calls).toHaveLength(1)
    const body = JSON.parse(String(calls[0]!.init?.body)) as { text: string }
    expect(body.text).toContain('*Lê Thị Lan*')
    expect(body.text).toContain('Zalo OA Bán hàng')
    expect(body.text).toContain('>Shop ơi còn hàng không?')
    expect(await nhatKy(s)).toEqual([{ workspace_id: WS_A, ket_qua: 'da_gui' }])
    expect(JSON.stringify(await s.db.all('SELECT * FROM bao_slack_nhat_ky'))).not.toContain('còn hàng')
  })

  it('tắt "kèm nội dung" ⇒ Slack chỉ nhận dòng báo', async () => {
    const s = await daNoi({}, { kemNoiDung: false })
    await giao(s, tin({ text: 'bí mật' }))
    expect(String(slackCalls(s)[0]!.init?.body)).not.toContain('bí mật')
  })

  it('khách không VIP / không gắn hồ sơ / hồ sơ đã xoá ⇒ không báo', async () => {
    const s = await daNoi({ contactTags: ['Mới'] })
    await giao(s, tin())
    await giao(s, tin({ contact: null }))
    const t = await daNoi({ missingContact: true })
    await giao(t, tin())
    expect(slackCalls(s)).toHaveLength(0)
    expect(slackCalls(t)).toHaveLength(0)
    expect((await nhatKy(s)).map((x) => x.ket_qua)).toEqual(['khong_vip', 'khong_vip'])
    expect((await nhatKy(t)).map((x) => x.ket_qua)).toEqual(['khong_vip'])
  })

  it('VIP theo hạng khi công ty cấu hình hạng', async () => {
    const s = await daNoi({ contactTags: [], contactTier: 'Gold' }, { theVip: '', hangVip: 'Gold' })
    await giao(s, tin())
    expect(slackCalls(s)).toHaveLength(1)
  })

  it('giãn cách theo hội thoại: tin thứ hai cùng hội thoại trong 10 phút bị bỏ; hội thoại khác vẫn báo', async () => {
    const s = await daNoi()
    await giao(s, tin())
    await giao(s, tin())
    await giao(s, tin({ conv: 'c0000000-0000-0000-0000-000000000002' }))
    expect(slackCalls(s)).toHaveLength(2)
    expect((await nhatKy(s)).map((x) => x.ket_qua)).toEqual(['da_gui', 'gan_day', 'da_gui'])
  })

  it('giãn cách 0 ⇒ báo mọi tin', async () => {
    const s = await daNoi({}, { gianCachPhut: 0 })
    await giao(s, tin())
    await giao(s, tin())
    expect(slackCalls(s)).toHaveLength(2)
  })

  it('NextX giao lại cùng sự kiện ⇒ Slack chỉ nhận một lần', async () => {
    const s = await daNoi({}, { gianCachPhut: 0 })
    const w = tin({ id: 'evt_lap' })
    expect((await giao(s, w)).status).toBe(200)
    expect(await (await giao(s, w)).json()).toEqual({ duplicate: true })
    expect(slackCalls(s)).toHaveLength(1)
  })

  it('Slack lỗi tạm (500 / mạng) ⇒ 503 để NextX giao lại; lần giao lại được xử lý', async () => {
    for (const slackStatus of [500, 'neterr'] as const) {
      const s = await daNoi({ slackStatus })
      const w = tin({ id: `evt_tam_${slackStatus}` })
      expect((await giao(s, w)).status).toBe(503)
      expect(await s.db.all('SELECT * FROM bao_slack_hoi_thoai')).toHaveLength(0)
      // Lần giao lại không bị coi là trùng.
      expect((await giao(s, w)).status).toBe(503)
      expect(slackCalls(s)).toHaveLength(2)
    }
  })

  it('URL Slack đã bị xoá (404) ⇒ 200, ghi "loi_url", không bắt NextX giao lại', async () => {
    const s = await daNoi({ slackStatus: 404 })
    expect((await giao(s, tin())).status).toBe(200)
    expect((await nhatKy(s)).map((x) => x.ket_qua)).toEqual(['loi_url'])
  })

  it('tin do nhân viên gửi (direction Out) ⇒ bỏ qua; công ty chưa nối Slack ⇒ không đọc khách', async () => {
    const s = await daNoi()
    await giao(s, tin({ direction: 'Out' }))
    expect(slackCalls(s)).toHaveLength(0)
    const t = await testServer({ contactTags: ['VIP'] })
    await giao(t, tin())
    expect(t.nx.calls.some((c) => c.url.includes('/crm/contacts/'))).toBe(false)
    expect((await nhatKy(t)).map((x) => x.ket_qua)).toEqual(['chua_cai'])
  })

  it('cài đặt tách theo công ty: công ty B chưa nối Slack thì không nhận báo của công ty A', async () => {
    const s = await daNoi()
    await giao(s, tin({ ws: WS_B }))
    expect(slackCalls(s)).toHaveLength(0)
    expect(await nhatKy(s)).toEqual([{ workspace_id: WS_B, ket_qua: 'chua_cai' }])
  })

  it('chữ ký sai ⇒ 401, không xử lý', async () => {
    const s = await daNoi()
    const w = tin()
    const res = await s.app.request('/bs/webhooks', { method: 'POST', headers: { ...w.headers, 'webhook-signature': 'v1,AAAA' }, body: w.raw })
    expect(res.status).toBe(401)
    expect(slackCalls(s)).toHaveLength(0)
  })

  it('công ty yêu cầu xoá dữ liệu ⇒ xoá nhật ký, giãn cách và URL Slack của công ty đó', async () => {
    const s = await daNoi()
    await giao(s, tin())
    await luu(s, { slackUrl: SLACK }, WS_B)
    await giao(s, tin({ ws: WS_B }))
    await giao(s, signedWebhook({ id: 'evt_xoa', type: 'app.data_erasure_requested', api_version: 'v1', created_at: new Date().toISOString(), workspace_id: WS_A, data: { object: {} } }))
    expect((await nhatKy(s)).map((x) => x.workspace_id)).toEqual([WS_B])
    expect(await s.db.all(`SELECT * FROM bao_slack_hoi_thoai WHERE workspace_id = ?`, [WS_A])).toHaveLength(0)
    expect(await s.db.all(`SELECT * FROM installs WHERE app = 'bao-slack' AND workspace_id = ?`, [WS_A])).toHaveLength(0)
  })
})

describe('App 03 — trang trong khung', () => {
  it('trang cài đặt: JS không lỗi cú pháp', async () => {
    const s = await testServer({ apps: [baoSlack], env: envFor('bao-slack') })
    kiemScript(await (await s.app.request('/bs/settings', { headers: { 'x-nextx-session': await s.kit.sign({ surface: 'settings.app' }) } })).text())
  })
})
