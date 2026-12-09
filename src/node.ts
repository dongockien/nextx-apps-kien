/**
 * Chạy trên máy cá nhân: `npm run dev` (nạp .env). CSDL sql.js ghi ra SQLITE_FILE.
 * Sau đó mở đường hầm https và `nextx app dev --url <https>` (luôn với NEXTX_PROFILE=sandbox).
 */
import { serve } from '@hono/node-server'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { buildServer } from './server.js'
import { openSqlJs } from './core/store.js'

const dir = join(process.cwd(), 'db')
const migrations = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(join(dir, f), 'utf8'))
// Khoá tài khoản dịch vụ Google: chỉ đọc vào bộ nhớ, không chép, không ghi log (Worker dùng secret GSHEET_SA_JSON).
if (process.env.GSHEET_SA_FILE && !process.env.GSHEET_SA_JSON) process.env.GSHEET_SA_JSON = readFileSync(process.env.GSHEET_SA_FILE, 'utf8')
const db = await openSqlJs(migrations, process.env.SQLITE_FILE || undefined)
const { app, enabled, runJobs, cfg } = buildServer({ env: process.env, db })

const port = Number(process.env.PORT ?? 3000)
serve({ fetch: app.fetch, port, hostname: '127.0.0.1' })
console.log(`Đang chạy http://127.0.0.1:${port} · API ${cfg.apiUrl} · app: ${enabled.join(', ') || '(chưa có — điền khoá trong .env)'}`)
if (!cfg.apiUrl.includes('-dev')) console.warn('⚠ NEXTX_API_URL không phải sandbox — việc này chỉ được chạy trên sandbox.')

setInterval(() => void runJobs(), 60_000)
