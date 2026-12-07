import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose'

/**
 * Vé ngữ cảnh NextX: ES256, sống 60 giây, aud = client_id của app. NextX gửi trong `Authorization: Bearer` khi gọi
 * thẻ/hành động, và trong `nx_ticket` (App Bridge 1) hoặc header phiên (App Bridge 2) khi mở trang app.
 * Claims đã thấy: ws (công ty), uid (người xem), record, surface, scopes, locale. Tài liệu công khai chưa liệt kê đủ (G-07).
 */
export interface ContextTicket extends JWTPayload {
  ws: string
  uid: string
  locale?: string
  surface?: string
  record?: { type: string | null; id: string | null }
  scopes?: string[]
}

export type TicketKeys = JWTVerifyGetKey

const cache = new Map<string, TicketKeys>()

/** Bộ khoá JWKS theo môi trường (sandbox: api-dev.nextx.vn). Giữ một bản mỗi apiUrl; jose tự làm mới khi gặp kid lạ. */
export function jwksFor(apiUrl: string): TicketKeys {
  let k = cache.get(apiUrl)
  if (!k) {
    k = createRemoteJWKSet(new URL(`${apiUrl}/.well-known/nextx-app-jwks.json`), { cooldownDuration: 30_000, timeoutDuration: 2_000 })
    cache.set(apiUrl, k)
  }
  return k
}

export class TicketError extends Error {}

export async function verifyTicket(raw: string | null | undefined, clientId: string, keys: TicketKeys): Promise<ContextTicket> {
  const token = raw?.startsWith('Bearer ') ? raw.slice(7).trim() : raw?.trim()
  if (!token) throw new TicketError('missing ticket')
  let payload: JWTPayload
  try {
    ;({ payload } = await jwtVerify(token, keys, { audience: clientId, algorithms: ['ES256'], clockTolerance: 5 }))
  } catch (e) {
    throw new TicketError(`invalid ticket: ${(e as Error).message}`)
  }
  const ws = payload.ws
  const uid = payload.uid
  if (typeof ws !== 'string' || !ws || typeof uid !== 'string' || !uid) throw new TicketError('ticket missing ws/uid')
  return { ...payload, ws, uid } as ContextTicket
}
