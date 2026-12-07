/**
 * Cửa chạy trên Cloudflare Workers (chờ duyệt nơi chạy — câu hỏi 3 của plan). Cần:
 *   compatibility_flags = ["nodejs_compat"]  (@nextxai/sdk/webhooks dùng node:crypto)
 *   D1 binding tên DB; migrations_dir = "db"; Cron Trigger "* * * * *" cho việc định kỳ.
 * Bí mật đặt bằng `wrangler secret put`, không ghi vào wrangler.toml.
 */
import { buildServer } from './server.js'
import { D1Db, type D1Like } from './core/store.js'
import type { Env } from './core/config.js'

type WorkerEnv = Env & { DB: D1Like }

let built: ReturnType<typeof buildServer> | null = null
const get = (env: WorkerEnv) => (built ??= buildServer({ env: env as Env, db: new D1Db(env.DB) }))

export default {
  fetch(req: Request, env: WorkerEnv) {
    return get(env).app.fetch(req)
  },
  async scheduled(_ev: unknown, env: WorkerEnv) {
    await get(env).runJobs(new Date())
  },
}
