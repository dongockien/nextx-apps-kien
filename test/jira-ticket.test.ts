import { describe, expect, it } from 'vitest'
import { adf, chuanSite, goiY, jiraTicket, kyVe } from '../src/apps/jira-ticket/index.js'
import { CONTACT, USER, envFor, kiemScript, testServer, validateCard, validateManifest, WS_A, WS_B } from './helpers.js'
import { readFileSync } from 'node:fs'

const SITE = 'https://cty-thu.atlassian.net'
const CONV = 'c0000000-0000-0000-0000-00000000000a'
const TOKEN = 'ATATT-gia-khong-phai-that-ABCD'

interface Jira { tao: { body: Record<string, any>; auth: string | null }[]; trangThai: Record<string, { name: string; key: string }>; status?: number; seq: number }

/** Máy chủ thử có Jira giả + hội thoại giả. WS_B không thấy hội thoại của WS_A (404). */
async function moMay(o: { status?: number; linked?: string | null } = {}) {
  const j: Jira = { tao: [], trangThai: {}, status: o.status, seq: 0 }
  const nextxCalls: { url: string; method: string; body: any }[] = []
  const s = await testServer({
    apps: [jiraTicket],
    env: envFor('jira-ticket'),
    extra: (url, init) => {
      const method = init?.method ?? 'GET'
      const body = (() => { try { return JSON.parse(String(init?.body)) } catch { return null } })()
      const auth = new Headers(init?.headers).get('authorization')
      if (url.startsWith(SITE)) {
        if (j.status) return Response.json({ errorMessages: ['bị từ chối'] }, { status: j.status })
        if (url.includes('/rest/api/3/project/KAN')) return Response.json({ name: 'kien-test', issueTypes: [{ name: 'Task' }, { name: 'Bug' }, { name: 'Subtask', subtask: true }] })
        if (url.includes('/rest/api/3/project/')) return Response.json({ errorMessages: ['No project'] }, { status: 404 })
        if (url.endsWith('/rest/api/3/issue') && method === 'POST') {
          const key = `KAN-${++j.seq}`
          j.tao.push({ body, auth })
          j.trangThai[key] = { name: 'To Do', key: 'new' }
          return Response.json({ id: '100', key }, { status: 201 })
        }
        const m = url.match(/\/rest\/api\/3\/issue\/([A-Z]+-\d+)\?fields=status/)
        if (m) {
          const t = j.trangThai[m[1]!]
          return t ? Response.json({ fields: { status: { name: t.name, statusCategory: { key: t.key } } } }) : Response.json({}, { status: 404 })
        }
        return new Response('?', { status: 404 })
      }
      if (url.includes('/api/v1/comm/conversations/') || url.includes('/app-events')) {
        const tok = new Headers(init?.headers).get('authorization') ?? ''
        nextxCalls.push({ url, method, body })
        if (!tok.includes(WS_A)) return Response.json({ title: 'Not Found' }, { status: 404 })
        if (url.endsWith('/app-fields') || url.endsWith('/app-events')) return Response.json({ ok: true })
        if (url.includes('/messages')) return Response.json({ items: [
          { direction: 'Out', senderName: 'Hà', content: 'Chào chị, em hỗ trợ được gì ạ?', sentAt: '2026-12-09T02:00:00Z' },
          { direction: 'In', senderName: 'Lan', content: 'App báo lỗi\nkhi thanh toán', sentAt: '2026-12-09T02:01:00Z' },
          { direction: 'In', content: 'Ghi chú nội bộ', isInternal: true, sentAt: '2026-12-09T02:02:00Z' },
        ] })
        return Response.json({ id: CONV, contactName: 'Lê Thị Lan', channelType: 'ZaloOa', channelAccountName: 'Zalo OA Bán hàng', linkedCrmContactId: o.linked === undefined ? CONTACT : o.linked })
      }
      return undefined
    },
  })
  return { ...s, jira: j, nextxCalls }
}
type S = Awaited<ReturnType<typeof moMay>>

const ve = (s: S, ws = WS_A, surface = 'settings.app') => s.kit.sign({ ws, surface })
const post = async (s: S, path: string, body: object, ws = WS_A) =>
  s.app.request(path, { method: 'POST', headers: { authorization: `Bearer ${await ve(s, ws)}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
const caiDat = (s: S, body: object = {}, ws = WS_A) =>
  post(s, '/jt/settings', { site: 'cty-thu.atlassian.net', email: 'it@cty.vn', token: TOKEN, projectKey: 'kan', issueType: 'task', ...body }, ws)
const tao = async (s: S, body: object = {}, ws = WS_A, ve?: string) =>
  s.app.request('/jt/tao', { method: 'POST', headers: { 'x-jt-ve': ve ?? (await kyVe('sec', { ws, uid: USER, conv: CONV })), 'content-type': 'application/json' },
    body: JSON.stringify({ tieuDe: 'Lỗi thanh toán', moTa: 'Đoạn 1\n\nĐoạn 2', khoa: 'k1', ...body }) })
const the = async (s: S, path: string, id: string, ws = WS_A) =>
  (await s.app.request(path, { method: 'POST', headers: { authorization: `Bearer ${await s.kit.sign({ ws, surface: 'chat.conversation.sidebar' })}`, 'content-type': 'application/json' }, body: JSON.stringify({ record: { id } }) })).json()

describe('App 10 — hàm thuần', () => {
  it('chỉ nhận site Jira Cloud (chặn gọi địa chỉ tuỳ ý)', () => {
    expect(chuanSite('Cty-Thu.atlassian.net/jira/for-you')).toBe(SITE)
    expect(chuanSite('https://cty-thu.atlassian.net')).toBe(SITE)
    expect(chuanSite('http://169.254.169.254')).toBeNull()
    expect(chuanSite('cty.atlassian.net.evil.com')).toBeNull()
    expect(chuanSite('jira.cty.vn')).toBeNull()
  })

  it('mô tả ADF: đoạn thành paragraph, xuống dòng thành hardBreak, bỏ đoạn rỗng', () => {
    expect(adf(['a\nb', '  ', 'c'])).toEqual({ type: 'doc', version: 1, content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }, { type: 'text', text: 'b' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'c' }] },
    ] })
  })

  it('gợi ý tiêu đề từ tin khách gần nhất', () => {
    const g = goiY({ id: 'x', contactName: 'Lan', channelAccountName: 'Zalo OA' }, [
      { direction: 'In', content: 'Không đăng nhập được   app', sentAt: '2026-12-09T02:00:00Z' },
      { direction: 'Out', senderName: 'Hà', content: 'Dạ em kiểm tra', sentAt: '2026-12-09T02:01:00Z' },
    ])
    expect(g.tieuDe).toBe('[Zalo OA] Lan: Không đăng nhập được app')
    expect(g.moTa).toContain('Hà (')
  })

  it('bản khai hợp lệ, có 2 trường hội thoại', () => {
    const m = JSON.parse(readFileSync('apps/jira-ticket/nextx.app.json', 'utf8'))
    expect(validateManifest(m), JSON.stringify(validateManifest.errors)).toBe(true)
    expect(m.data.fields.map((f: { key: string }) => f.key)).toEqual(['jira_ticket', 'jira_trang_thai'])
  })
})

describe('App 10 — cài đặt', () => {
  it('kiểm kết nối rồi lưu; token mã hoá, không trả lại token', async () => {
    const s = await moMay()
    const r = await caiDat(s)
    expect(r.status).toBe(200)
    const j = await r.json()
    expect(j.result).toEqual({ projectName: 'kien-test', issueType: 'Task', tokenCuoi: 'ABCD' })
    const raw = JSON.stringify(await s.db.all(`SELECT * FROM installs`)) + JSON.stringify(await s.db.all(`SELECT * FROM settings`).catch(() => []))
    expect(raw).not.toContain(TOKEN)
  })

  it('loại ticket không có ⇒ báo danh sách loại hợp lệ', async () => {
    const s = await moMay()
    const r = await caiDat(s, { issueType: 'Story' })
    expect(r.status).toBe(422)
    expect((await r.json()).error.message).toContain('Có: Task, Bug')
  })

  it('sai site / sai key / Jira 401 ⇒ câu lỗi rõ', async () => {
    const s = await moMay()
    expect((await (await caiDat(s, { site: 'jira.cty.vn' })).json()).error.message).toMatch(/atlassian\.net/)
    expect((await (await caiDat(s, { projectKey: 'XYZ' })).json()).error.message).toMatch(/Không thấy project XYZ/)
    s.jira.status = 401
    expect((await (await caiDat(s)).json()).error.message).toMatch(/email\/API token/)
  })

  it('để trống token giữ token cũ; đổi email mà không nhập token ⇒ bắt nhập', async () => {
    const s = await moMay()
    await caiDat(s)
    expect((await caiDat(s, { token: '' })).status).toBe(200)
    expect((await (await caiDat(s, { token: '', email: 'khac@cty.vn' })).json()).error.message).toBe('Nhập API token')
  })
})

describe('App 10 — tạo ticket', () => {
  it('chưa nối Jira ⇒ thẻ mời cài đặt; tạo bị chặn', async () => {
    const s = await moMay()
    const c = await the(s, '/jt/cards/conversation', CONV)
    expect(validateCard(c)).toBe(true)
    expect(JSON.stringify(c)).toContain('Chưa nối Jira')
    expect((await tao(s)).status).toBe(422)
  })

  it('tạo đúng project/loại, ADF, Basic auth; ghi trường hội thoại + dòng thời gian khách; thẻ hiện trạng thái', async () => {
    const s = await moMay()
    await caiDat(s)
    expect(validateCard(await the(s, '/jt/cards/conversation', CONV))).toBe(true)
    const r = await tao(s)
    expect(r.status).toBe(200)
    expect((await r.json()).result).toEqual({ key: 'KAN-1', url: `${SITE}/browse/KAN-1` })
    const t = s.jira.tao[0]!
    expect(t.auth).toBe(`Basic ${Buffer.from(`it@cty.vn:${TOKEN}`).toString('base64')}`)
    expect(t.body.fields).toMatchObject({ project: { key: 'KAN' }, issuetype: { name: 'Task' }, summary: 'Lỗi thanh toán', labels: ['nextx'] })
    expect(t.body.fields.description.content).toHaveLength(3)

    const af = s.nextxCalls.find((x) => x.url.endsWith('/app-fields'))!
    expect(af.method).toBe('PATCH')
    expect(af.body.values).toEqual({ 'app.ticket-jira.jira_ticket': 'KAN-1', 'app.ticket-jira.jira_trang_thai': 'To Do' })
    expect(s.nextxCalls.find((x) => x.url.endsWith(`/crm/contacts/${CONTACT}/app-events`))?.body).toMatchObject({ title: 'Đã tạo ticket Jira KAN-1', externalId: 'KAN-1' })

    const c = await the(s, '/jt/cards/conversation', CONV)
    expect(validateCard(c)).toBe(true)
    expect(JSON.stringify(c)).toContain('To Do')
    const k = await the(s, '/jt/cards/contact', CONTACT)
    expect(validateCard(k)).toBe(true)
    expect(JSON.stringify(k)).toContain('KAN-1')
  })

  it('bấm hai lần cùng khoá ⇒ chỉ một ticket', async () => {
    const s = await moMay()
    await caiDat(s)
    const [a, b] = [await tao(s), await tao(s)]
    expect((await a.json()).result.key).toBe('KAN-1')
    expect((await b.json()).result.key).toBe('KAN-1')
    expect(s.jira.tao).toHaveLength(1)
  })

  it('hội thoại không gắn khách ⇒ vẫn tạo, không ghi dòng thời gian', async () => {
    const s = await moMay({ linked: null })
    await caiDat(s)
    expect((await tao(s)).status).toBe(200)
    expect(s.nextxCalls.some((x) => x.url.endsWith('/app-events'))).toBe(false)
  })

  it('công ty khác không tạo được ticket cho hội thoại không phải của mình; không thấy ticket của công ty khác', async () => {
    const s = await moMay()
    await caiDat(s)
    await caiDat(s, {}, WS_B)
    await tao(s)
    const r = await tao(s, { khoa: 'k2' }, WS_B)
    expect(r.status).toBe(422)
    expect((await r.json()).error.message).toBe('Không thấy hội thoại này')
    expect(s.jira.tao).toHaveLength(1)
    expect(JSON.stringify(await the(s, '/jt/cards/conversation', CONV, WS_B))).not.toContain('KAN-1')
  })

  it('Jira lỗi khi tạo ⇒ câu lỗi, không ghi gì; khoá dùng lại được', async () => {
    const s = await moMay()
    await caiDat(s)
    s.jira.status = 403
    const r = await tao(s)
    expect((await r.json()).error.message).toMatch(/không có quyền tạo ticket trong KAN/)
    expect(await s.db.all(`SELECT * FROM jira_ticket`)).toHaveLength(0)
    s.jira.status = undefined
    expect((await tao(s)).status).toBe(200)
  })

  it('vé hộp thoại: thẻ ký vé trên nút; vé giả / hết hạn ⇒ 401; trang mở được bằng vé đúng', async () => {
    const s = await moMay()
    await caiDat(s)
    const c = await the(s, '/jt/cards/conversation', CONV)
    const url = JSON.stringify(c).match(/"url":"([^"]+\/jt\/tao\/[^"]+)"/)![1]!
    const ve = url.split('/jt/tao/')[1]!
    const tr = await s.app.request(`/jt/tao/${ve}`)
    expect(tr.status).toBe(200)
    const html = await tr.text()
    expect(html).toContain('[Zalo OA Bán hàng] Lê Thị Lan: App báo lỗi khi thanh toán')
    expect(html).not.toContain('Ghi chú nội bộ')
    expect((await s.app.request(`/jt/tao/${ve.slice(0, -2)}xx`)).status).toBe(401)
    const cu = await kyVe('sec', { ws: WS_A, uid: USER, conv: CONV }, Date.now() - 16 * 60_000)
    expect((await tao(s, {}, WS_A, cu)).status).toBe(401)
    expect((await tao(s, {}, WS_A, await kyVe('khoa-khac', { ws: WS_A, uid: USER, conv: CONV }))).status).toBe(401)
    expect(s.jira.tao).toHaveLength(0)
  })
  it('thiếu tiêu đề / quá dài ⇒ 422', async () => {
    const s = await moMay()
    await caiDat(s)
    expect((await tao(s, { tieuDe: '   ' })).status).toBe(422)
    expect((await tao(s, { tieuDe: 'x'.repeat(201) })).status).toBe(422)
  })
})

describe('App 10 — trang trong khung', () => {
  it('trang cài đặt (trước/sau khi nối) và hộp thoại tạo ticket: JS không lỗi cú pháp', async () => {
    const s = await moMay()
    const mo = async (path: string) => (await s.app.request(path, { headers: { 'x-nextx-session': await ve(s) } })).text()
    kiemScript(await mo('/jt/settings'))
    await caiDat(s)
    kiemScript(await mo('/jt/settings'))
    const html = await (await s.app.request(`/jt/tao/${await kyVe('sec', { ws: WS_A, uid: USER, conv: CONV })}`)).text()
    expect(html).toContain('Tạo ticket')
    kiemScript(html)
  })
})
