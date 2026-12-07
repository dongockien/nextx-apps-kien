import type { Db } from './store.js'
import { first } from './store.js'

export class IdemBusyError extends Error {}

/**
 * Chạy `fn` đúng một lần cho mỗi (app, công ty, khoá). Gọi lại cùng khoá ⇒ trả kết quả đã lưu, không chạy lần hai.
 * Lần trước đang chạy dở ⇒ IdemBusyError (route trả 409/503 để NextX thử lại sau). `fn` lỗi ⇒ xoá dấu, lần sau chạy lại.
 */
export async function once<T>(db: Db, app: string, ws: string, key: string, fn: () => Promise<T>, now = new Date()): Promise<{ result: T; replay: boolean }> {
  if (!key || key.length > 200) throw new Error('Idempotency-Key thiếu hoặc quá dài')
  const claimed = await db.run(
    `INSERT INTO idem (app, workspace_id, key, status, created_at) VALUES (?, ?, ?, 'running', ?) ON CONFLICT DO NOTHING`,
    [app, ws, key, now.toISOString()],
  )
  if (claimed.changes === 0) {
    const row = await first<{ status: string; result: string | null }>(db, `SELECT status, result FROM idem WHERE app = ? AND workspace_id = ? AND key = ?`, [app, ws, key])
    if (row?.status === 'done') return { result: JSON.parse(row.result ?? 'null') as T, replay: true }
    throw new IdemBusyError('đang xử lý lần trước')
  }
  try {
    const result = await fn()
    await db.run(`UPDATE idem SET status = 'done', result = ? WHERE app = ? AND workspace_id = ? AND key = ?`, [JSON.stringify(result ?? null), app, ws, key])
    return { result, replay: false }
  } catch (e) {
    await db.run(`DELETE FROM idem WHERE app = ? AND workspace_id = ? AND key = ?`, [app, ws, key])
    throw e
  }
}
