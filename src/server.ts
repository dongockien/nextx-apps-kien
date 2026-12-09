import { Hono } from 'hono'
import { mountLifecycle, type AppDef, type AppDeps } from './core/app.js'
import { credentialsOf, loadConfig, type Env } from './core/config.js'
import { logger, type Logger } from './core/log.js'
import { NextxClient } from './core/nextx.js'
import type { Db } from './core/store.js'
import { jwksFor, type TicketKeys } from './core/ticket.js'
import { APPS } from './apps/index.js'

export interface BuildOptions {
  env: Env
  db: Db
  /** Thay JWKS (test). Mặc định JWKS của môi trường NEXTX_API_URL. */
  keys?: TicketKeys
  /** Thay fetch tới NextX và dịch vụ ngoài (test). */
  fetchImpl?: typeof fetch
  log?: Logger
  apps?: AppDef[]
}

/**
 * Một dịch vụ cho mọi app. App nào chưa có bộ khoá (<APP>_CLIENT_ID/_CLIENT_SECRET/_WEBHOOK_SECRET) thì bỏ qua,
 * máy chủ vẫn chạy các app còn lại.
 */
export function buildServer(o: BuildOptions) {
  const cfg = loadConfig(o.env)
  const log = o.log ?? logger({ svc: 'nextx-apps-kien' })
  const keys = o.keys ?? jwksFor(cfg.apiUrl)
  const r = new Hono()
  const enabled: { def: AppDef; deps: AppDeps }[] = []

  for (const def of o.apps ?? APPS) {
    const creds = credentialsOf(def.name, o.env)
    if (!creds) {
      log('warn', 'bỏ qua app chưa có khoá', { app: def.name })
      continue
    }
    const deps: AppDeps = { app: def.name, db: o.db, client: new NextxClient(cfg.apiUrl, creds, o.fetchImpl), creds, keys, cfg, log, http: o.fetchImpl ?? ((...a) => fetch(...a)) }
    mountLifecycle(r, def, deps)
    def.routes(r, deps)
    enabled.push({ def, deps })
  }

  r.get('/health', (c) => c.json({ ok: true, apps: enabled.map((x) => x.def.name), api: cfg.apiUrl }))
  r.notFound((c) => c.json({ error: 'not found' }, 404))
  r.onError((e, c) => {
    log('error', 'lỗi không bắt', { path: c.req.path, err: e.message })
    return c.json({ error: 'internal error' }, 500)
  })

  /** Chạy các việc định kỳ đến hạn (Node gọi theo setInterval, Worker gọi từ Cron Trigger). */
  const runJobs = async (now = new Date(), filter?: (everyMs: number) => boolean) => {
    for (const { def, deps } of enabled)
      for (const job of def.jobs ?? [])
        if (!filter || filter(job.everyMs))
          await job.run(deps, now).catch((e) => log('error', 'việc định kỳ lỗi', { app: def.name, err: (e as Error).message }))
  }

  return { app: r, enabled: enabled.map((x) => x.def.name), runJobs, cfg }
}
