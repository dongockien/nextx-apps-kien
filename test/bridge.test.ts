import { describe, expect, it } from 'vitest'
import { CONTACT, testServer, WS_A, WS_B } from './helpers.js'

type S = Awaited<ReturnType<typeof testServer>>
const openPage = (s: S, headers: Record<string, string> = {}, qs = '') => s.app.request(`/mau/settings${qs}`, { headers })
const save = (s: S, auth: string | null, body: unknown) =>
  s.app.request('/mau/settings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) },
    body: JSON.stringify(body),
  })
const cardText = async (s: S, ws = WS_A) =>
  JSON.stringify(await (await s.app.request('/mau/cards/contact', {
    method: 'POST',
    headers: { authorization: `Bearer ${await s.kit.sign({ ws })}`, 'content-type': 'application/json' },
    body: JSON.stringify({ record: { type: 'crm.contact', id: CONTACT } }),
  })).json())

describe('App Bridge v2 — trang trong khung NextX', () => {
  it('mở không vé ⇒ trang khởi động: nạp SDK bridge 2, xin vé, không lưu đệm, không có dữ liệu', async () => {
    const s = await testServer()
    const res = await openPage(s)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const html = await res.text()
    expect(html).toContain('@nextxai/app-bridge@2/dist/app-bridge.min.js')
    expect(html).toContain('getSessionToken')
    expect(html).toContain('x-nextx-session')
    expect(html).not.toContain('Lời chào')
  })

  it('tải lại kèm vé ở x-nextx-session ⇒ trang thật, có bộ giao diện NextX và nxApi', async () => {
    const s = await testServer()
    const html = await (await openPage(s, { 'x-nextx-session': await s.kit.sign() })).text()
    expect(html).toContain('Lời chào')
    expect(html).toContain('app-ui.min.js')
    expect(html).toContain('window.nxApi')
  })

  it('bridge 1 (vé trên URL) vẫn mở được', async () => {
    const s = await testServer()
    const res = await openPage(s, {}, `?nx_ticket=${await s.kit.sign()}`)
    expect(await res.text()).toContain('Lời chào')
  })

  it('vé sai / của app khác / hết hạn ⇒ 401 kèm câu mở lại', async () => {
    const s = await testServer()
    for (const t of ['rac', await s.kit.sign({}, { aud: 'nxa_khac' }), await s.kit.sign({}, { expSec: -120 })]) {
      const res = await openPage(s, { 'x-nextx-session': t })
      expect(res.status).toBe(401)
      expect(await res.text()).toContain('mở lại từ NextX')
    }
  })

  it('lưu qua nxApi: không vé ⇒ 401; quá dài ⇒ 422 câu đọc được; đúng ⇒ lưu, thẻ hiện lời chào', async () => {
    const s = await testServer()
    expect((await save(s, null, { loiChao: 'Xin chào' })).status).toBe(401)
    const dai = await save(s, `Bearer ${await s.kit.sign()}`, { loiChao: 'x'.repeat(81) })
    expect(dai.status).toBe(422)
    expect((await dai.json()).error.message).toContain('tối đa 80')
    const ok = await save(s, `Bearer ${await s.kit.sign()}`, { loiChao: '  Chào khách VIP  ' })
    expect(ok.status).toBe(200)
    expect((await ok.json()).result).toEqual({ loiChao: 'Chào khách VIP' })
    expect(await cardText(s)).toContain('Chào khách VIP')
  })

  it('cài đặt tách theo công ty', async () => {
    const s = await testServer()
    await save(s, `Bearer ${await s.kit.sign({ ws: WS_A })}`, { loiChao: 'Của công ty A' })
    expect(await cardText(s, WS_B)).not.toContain('Của công ty A')
    const htmlB = await (await openPage(s, { 'x-nextx-session': await s.kit.sign({ ws: WS_B }) })).text()
    expect(htmlB).not.toContain('Của công ty A')
  })

  it('dữ liệu khách nhập được thoát ký tự khi vẽ lại trang', async () => {
    const s = await testServer()
    await save(s, `Bearer ${await s.kit.sign()}`, { loiChao: '"><img src=x onerror=alert(1)>' })
    const html = await (await openPage(s, { 'x-nextx-session': await s.kit.sign() })).text()
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&quot;&gt;&lt;img')
  })
})
