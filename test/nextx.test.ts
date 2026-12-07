import { describe, expect, it } from 'vitest'
import { NextxApiError, NextxClient } from '../src/core/nextx.js'
import { API, fakeNextx, WS_A, WS_B } from './helpers.js'

const creds = { clientId: 'nxa_x', clientSecret: 'bi-mat-khong-in', webhookSecret: 'whsec_x' }

describe('token theo công ty (client_credentials)', () => {
  it('mỗi công ty một token, gửi đúng workspace_id, đệm token', async () => {
    const nx = fakeNextx()
    const c = new NextxClient(API, creds, nx.fetch)
    const a1 = await c.token(WS_A)
    const b1 = await c.token(WS_B)
    const a2 = await c.token(WS_A)
    expect(a1).not.toBe(b1)
    expect(a2).toBe(a1)
    const tokenCalls = nx.calls.filter((x) => x.url.endsWith('/oauth2/token'))
    expect(tokenCalls).toHaveLength(2)
    expect(tokenCalls.map((x) => new URLSearchParams(String(x.init?.body)).get('workspace_id'))).toEqual([WS_A, WS_B])
    expect(new URLSearchParams(String(tokenCalls[0]!.init?.body)).get('grant_type')).toBe('client_credentials')
  })

  it('nhiều lời gọi đồng thời của một công ty ⇒ chỉ xin token một lần', async () => {
    const nx = fakeNextx()
    const c = new NextxClient(API, creds, nx.fetch)
    await Promise.all([c.token(WS_A), c.token(WS_A), c.token(WS_A)])
    expect(nx.calls.filter((x) => x.url.endsWith('/oauth2/token'))).toHaveLength(1)
  })

  it('API trả 401 ⇒ xin token mới, thử lại đúng một lần', async () => {
    let apiCalls = 0
    const f: typeof fetch = async (input, init) => {
      const url = String(input)
      if (url.endsWith('/oauth2/token')) return Response.json({ access_token: `t${Math.random()}`, expires_in: 3600 })
      apiCalls++
      return apiCalls === 1 ? new Response('', { status: 401 }) : Response.json({ ok: true, auth: (init?.headers as Record<string, string>).authorization })
    }
    const c = new NextxClient(API, creds, f)
    await expect(c.raw(WS_A, 'GET', '/api/v1/gym/members')).resolves.toMatchObject({ ok: true })
    expect(apiCalls).toBe(2)
  })

  it('lỗi cấp token không làm lộ secret trong thông báo lỗi', async () => {
    const f: typeof fetch = async () => new Response('invalid_client client_secret=bi-mat-khong-in', { status: 401 })
    const c = new NextxClient(API, creds, f)
    const err = (await c.token(WS_A).catch((e: unknown) => e)) as NextxApiError
    expect(err).toBeInstanceOf(NextxApiError)
    expect(String(err.message)).not.toContain('bi-mat-khong-in')
  })

  it('429 ⇒ lỗi mang số giây Retry-After', async () => {
    const f: typeof fetch = async (input) =>
      String(input).endsWith('/oauth2/token') ? Response.json({ access_token: 't', expires_in: 3600 }) : new Response('', { status: 429, headers: { 'retry-after': '7' } })
    const c = new NextxClient(API, creds, f)
    await expect(c.raw(WS_A, 'GET', '/x')).rejects.toMatchObject({ status: 429, retryAfter: 7 })
  })

  it('client có kiểu của SDK dùng token của đúng công ty', async () => {
    const nx = fakeNextx()
    const c = new NextxClient(API, creds, nx.fetch)
    const { data } = await c.api(WS_B).GET('/api/v1/crm/contacts/{id}', { params: { path: { id: 'abc' } } })
    expect(data?.fullName).toBe('Nguyễn Văn A')
    const apiCall = nx.calls.find((x) => x.url.includes('/crm/contacts/'))!
    expect(new Headers(apiCall.init?.headers).get('authorization')).toMatch(new RegExp(`^Bearer tok-${WS_B}-`))
  })
})
