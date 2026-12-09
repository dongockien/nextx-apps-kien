/** Cấu hình đọc từ biến môi trường (Node: process.env; Worker: env binding). Không có giá trị bí mật mặc định. */
export type Env = Record<string, string | undefined>

export interface AppCredentials {
  clientId: string
  clientSecret: string
  webhookSecret: string
}

export interface Config {
  apiUrl: string
  publicUrl: string
  dataKey: string | null
  /** Tài khoản dịch vụ Google của nhà phát triển app (App 04 đọc Sheet khách chia sẻ). Null = chưa cấu hình. */
  googleSa: GoogleSa | null
}

export interface GoogleSa {
  email: string
  privateKey: string
}

/** Mặc định là SANDBOX — prod chỉ khi đặt NEXTX_API_URL rõ ràng. */
export const SANDBOX_API = 'https://api-dev.nextx.vn'

export function loadConfig(env: Env): Config {
  const dataKey = env.APP_DATA_KEY ?? ''
  return {
    apiUrl: (env.NEXTX_API_URL || SANDBOX_API).replace(/\/$/, ''),
    publicUrl: (env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, ''),
    dataKey: base64Length(dataKey) === 32 ? dataKey : null,
    googleSa: googleSaOf(env.GSHEET_SA_JSON),
  }
}

/** Tiền tố biến môi trường của một app: "han-muc" ⇒ HAN_MUC. */
export const envPrefix = (app: string) => app.toUpperCase().replace(/-/g, '_')

/** Bộ ba khoá của app, hoặc null khi thiếu (app đó bị bỏ qua, máy chủ vẫn chạy). */
export function credentialsOf(app: string, env: Env): AppCredentials | null {
  const p = envPrefix(app)
  const clientId = env[`${p}_CLIENT_ID`]
  const clientSecret = env[`${p}_CLIENT_SECRET`]
  const webhookSecret = env[`${p}_WEBHOOK_SECRET`]
  if (!clientId || !clientSecret || !webhookSecret) return null
  return { clientId, clientSecret, webhookSecret }
}

/** Nội dung tệp khoá JSON của tài khoản dịch vụ (Worker: secret GSHEET_SA_JSON; Node: node.ts đọc từ GSHEET_SA_FILE). */
function googleSaOf(raw: string | undefined): GoogleSa | null {
  if (!raw) return null
  try {
    const j = JSON.parse(raw) as { type?: string; client_email?: string; private_key?: string }
    return j.type === 'service_account' && j.client_email && j.private_key ? { email: j.client_email, privateKey: j.private_key } : null
  } catch {
    return null
  }
}

function base64Length(s: string): number {
  try {
    return atob(s).length
  } catch {
    return 0
  }
}
