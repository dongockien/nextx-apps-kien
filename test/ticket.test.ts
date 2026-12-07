import { generateKeyPair } from 'jose'
import { describe, expect, it } from 'vitest'
import { TicketError, verifyTicket } from '../src/core/ticket.js'
import { CLIENT_ID, ticketKit, USER, WS_A } from './helpers.js'

describe('vé ngữ cảnh', () => {
  it('vé đúng ⇒ trả công ty, người xem, bản ghi', async () => {
    const { keys, sign } = await ticketKit()
    const t = await verifyTicket(`Bearer ${await sign()}`, CLIENT_ID, keys)
    expect(t).toMatchObject({ ws: WS_A, uid: USER, record: { type: 'crm.contact' } })
  })

  it.each([
    ['không có vé', async () => undefined],
    ['chuỗi rác', async () => 'Bearer abc.def.ghi'],
  ])('%s ⇒ TicketError', async (_n, make) => {
    const { keys } = await ticketKit()
    await expect(verifyTicket(await make(), CLIENT_ID, keys)).rejects.toBeInstanceOf(TicketError)
  })

  it('vé của app khác (aud sai) ⇒ TicketError', async () => {
    const { keys, sign } = await ticketKit()
    await expect(verifyTicket(await sign({}, { aud: 'nxa_app_khac' }), CLIENT_ID, keys)).rejects.toThrow(/aud/)
  })

  it('vé hết hạn ⇒ TicketError', async () => {
    const { keys, sign } = await ticketKit()
    await expect(verifyTicket(await sign({}, { expSec: -60 }), CLIENT_ID, keys)).rejects.toThrow(/exp/)
  })

  it('vé ký bằng khoá lạ ⇒ TicketError', async () => {
    const { keys, sign } = await ticketKit()
    const other = await generateKeyPair('ES256')
    await expect(verifyTicket(await sign({}, { key: other.privateKey }), CLIENT_ID, keys)).rejects.toBeInstanceOf(TicketError)
  })

  it('vé thiếu công ty ⇒ TicketError', async () => {
    const { keys, sign } = await ticketKit()
    await expect(verifyTicket(await sign({ ws: '' }), CLIENT_ID, keys)).rejects.toThrow(/ws/)
  })
})
