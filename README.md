# nextx-apps-kien

Ứng dụng trên nền tảng mở rộng NextX, làm ở vai **đối tác bên ngoài**: chỉ dùng tài liệu công khai (developers.nextx.vn), `@nextxai/sdk`, `@nextxai/cli`, công ty thử trên **sandbox**. Một dịch vụ cho mọi app, mỗi app một OAuth client.

## Cấu trúc
```
apps/<app>/nextx.app.json     bản khai (URL dùng máy chủ của dịch vụ)
src/core/                     khung dùng chung
  ticket.ts    kiểm vé ngữ cảnh (JWKS, ES256, aud = client_id)
  nextx.ts     token client_credentials theo công ty + client có kiểu của @nextxai/sdk; raw() cho đường ngoài openapi
  app.ts       webhook vòng đời (cài/gỡ/xoá dữ liệu), route thẻ, route ⚡ hành động chống trùng, cài đặt theo công ty
  blocks.ts    khối thẻ theo schema công khai; thẻ rỗng/lỗi; giới hạn 40 khối, 32 KB, ttl ≤ 300
  idem.ts      chạy đúng một lần theo Idempotency-Key
  store.ts     CSDL kiểu SQLite: sql.js (máy, test) · D1 (Workers); xoá dữ liệu theo công ty
  secure.ts    gói trạng thái có ký cho biểu mẫu trang app; AES-GCM cho bí mật của khách
  format.ts    tiền VND, %, ngày giờ Việt Nam
  log.ts       nhật ký JSON, che SĐT/email/token
src/apps/<app>/               mã riêng từng app; đăng ký ở src/apps/index.ts
db/*.sql                      lược đồ (chạy lần lượt, idempotent)
test/                         vitest; test/fixtures = schema công khai tải 07/12/2026
```
App `mau` chỉ để kiểm khung (dùng app "thu-nghiem-kien" trên sandbox), không tính vào 10 app.

## Chạy trên máy
```powershell
npm ci
Copy-Item .env.example .env      # điền khoá bằng Read-Host -AsSecureString, không dán vào chat
npm run check                    # kiểm kiểu + test
npm run dev                      # http://127.0.0.1:3000
$env:NEXTX_PROFILE = "sandbox"   # luôn dùng hồ sơ CLI riêng cho sandbox
nextx --sandbox app dev --url <https của đường hầm>
```
Thứ tự đã đo 04/12: công ty Developer workspace (TRIALDEV) → `app link` → `app deploy` → máy chủ + đường hầm → `app dev`.

## Luật
- Chỉ sandbox (`NEXTX_API_URL=https://api-dev.nextx.vn` là mặc định). Không công ty thật, không prod.
- Không commit `.env`, không in vé/token/secret ra nhật ký.
- Khác biệt giữa khách nằm ở cài đặt theo công ty (`installs.settings`), không rẽ nhánh code theo khách.
- App có quyền `gym.*` phải tạo ở cổng Gym Master (developers-dev.gymmaster.vn), không ở cổng NextX.

## Quy trình git (theo repo first-party của NextX)
- `develop` là nhánh chính, chỉ tiến bằng PR đã có CI xanh; không commit thẳng.
- Mỗi việc một nhánh: `git switch -c feat/<việc> develop` (vd `feat/app01-hoa-hong`), sửa lỗi `fix/<việc>`.
- Commit: `feat(<phạm vi>): <mô tả tiếng Việt>` — phạm vi là `khung`, `mau`, `app01`…; `fix(...)`, `test(...)`, `docs(...)`, `ci(...)`.
- Trước khi mở PR ("ổn để đẩy"): `npm run check` đạt; có bằng chứng chạy sandbox (log, số đo, ảnh); diff chỉ chứa tệp của việc; `git diff --staged` đã đọc, không `git add .` khi có tệp lạ.
- PR vào `develop`, gộp kiểu **Squash and merge**, xoá nhánh sau khi gộp.
