/**
 * Lớp CSDL tối giản, cú pháp SQLite (`?`): Cloudflare D1 khi chạy thử, sql.js khi chạy trên máy và trong test.
 * Luật tách công ty: MỌI bảng của app có cột workspace_id và mọi câu lệnh lọc theo nó; xoá dữ liệu công ty đi qua
 * `eraseWorkspace` với danh sách bảng app tự khai.
 */
export type Param = string | number | null
export interface Db {
  all<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T[]>
  run(sql: string, params?: Param[]): Promise<{ changes: number }>
}

export async function first<T = Record<string, unknown>>(db: Db, sql: string, params?: Param[]): Promise<T | undefined> {
  return (await db.all<T>(sql, params))[0]
}

const TABLE = /^[a-z][a-z0-9_]{1,40}$/

/** Xoá toàn bộ dữ liệu của một công ty trong các bảng app khai (tên bảng kiểm bằng regex — không nối chuỗi tuỳ ý). */
export async function eraseWorkspace(db: Db, tables: readonly string[], ws: string): Promise<number> {
  let n = 0
  for (const t of tables) {
    if (!TABLE.test(t)) throw new Error(`tên bảng không hợp lệ: ${t}`)
    n += (await db.run(`DELETE FROM ${t} WHERE workspace_id = ?`, [ws])).changes
  }
  return n
}

/* ---------- sql.js (máy cá nhân, test) ---------- */

type SqlJsDatabase = import('sql.js').Database

export class SqlJsDb implements Db {
  constructor(readonly raw: SqlJsDatabase, private readonly onWrite?: () => void) {}

  async all<T>(sql: string, params: Param[] = []): Promise<T[]> {
    const st = this.raw.prepare(sql)
    try {
      st.bind(params)
      const rows: T[] = []
      while (st.step()) rows.push(st.getAsObject() as T)
      return rows
    } finally {
      st.free()
    }
  }

  async run(sql: string, params: Param[] = []) {
    this.raw.run(sql, params)
    const changes = this.raw.getRowsModified()
    this.onWrite?.()
    return { changes }
  }

  exec(sql: string) {
    this.raw.exec(sql)
    this.onWrite?.()
  }
}

/** Mở sql.js; `file` có thì nạp từ tệp và ghi lại sau mỗi lệnh ghi (chỉ dùng trên máy, không dùng khi chạy thật). */
export async function openSqlJs(migrations: string[], file?: string): Promise<SqlJsDb> {
  const { default: initSqlJs } = await import('sql.js')
  const SQL = await initSqlJs()
  const fs = file ? await import('node:fs') : null
  const data = fs && file && fs.existsSync(file) ? fs.readFileSync(file) : undefined
  const raw = new SQL.Database(data)
  const db = new SqlJsDb(raw, fs && file ? () => fs.writeFileSync(file, raw.export()) : undefined)
  for (const m of migrations) db.exec(m)
  return db
}

/* ---------- Cloudflare D1 (chạy thử) ---------- */

/** Kiểu tối thiểu của D1 binding — tránh phụ thuộc @cloudflare/workers-types. */
export interface D1Like {
  prepare(sql: string): { bind(...v: Param[]): { all<T>(): Promise<{ results: T[] }>; run(): Promise<{ meta: { changes?: number } }> } }
}

export class D1Db implements Db {
  constructor(private readonly d1: D1Like) {}
  async all<T>(sql: string, params: Param[] = []) {
    return (await this.d1.prepare(sql).bind(...params).all<T>()).results
  }
  async run(sql: string, params: Param[] = []) {
    const r = await this.d1.prepare(sql).bind(...params).run()
    return { changes: r.meta.changes ?? 0 }
  }
}
