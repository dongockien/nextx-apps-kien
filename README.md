# nextx-apps-kien

Mười ứng dụng mở rộng cho nền tảng **NextX** (CRM, Bán hàng, Gym, Chat, Nhân sự), làm ở vai **đối tác bên ngoài**: chỉ dùng tài liệu công khai ([developers.nextx.vn](https://developers.nextx.vn)), SDK `@nextxai/sdk`, CLI `@nextxai/cli` và công ty thử trên **sandbox**. Một dịch vụ chạy mọi app; mỗi app một OAuth client.

> Trạng thái: **khung dùng chung xong (T2, chờ duyệt) + App Bridge v2 cho trang trong khung (đã chạy trên sandbox)**. Tiếp theo: App 05 (App 01 chờ mentor chọn hướng vì trùng hoa hồng có sẵn của lõi).

## Tiến độ

| Việc | Nội dung | Trạng thái | Xong khi |
|---|---|---|---|
| T0 | Plan + phương án 10 app | ✅ Đã duyệt | Plan được duyệt |
| T1 | Thử tay sandbox: CLI, OAuth app, thẻ mẫu | 🟡 Chờ duyệt (làm 04/12/2026) | Thẻ mẫu hiện trong hồ sơ khách ở công ty thử |
| T2 | Repo + khung dùng chung + CI | 🟡 Chờ duyệt (làm 07/12/2026) | Test xanh: vé sai ⇒ 401, token theo công ty, chống trùng, tách dữ liệu hai công ty; chạy thật trên sandbox |
| T3 | App 01 · Hoa hồng bậc thang (Bán hàng, Gym) | ⏳ Tiếp theo | Kỳ chốt khớp bảng tính tay; check xanh; gỡ app xoá dữ liệu |
| T4 | App 02 · Báo giá PDF theo mẫu riêng (Bán hàng) | Chưa làm | Bấm ⇒ PDF đúng mẫu, link trên dòng thời gian đơn |
| T5 | App 03 · Báo Slack khi khách VIP nhắn (Chat) | Chưa làm | Kênh Slack nhận tin trong 30 giây |
| T6 | App 04 · Đơn bán từ Google Sheet (Bán hàng) | Chưa làm | Dòng mới ⇒ đơn trong 5 phút, chạy lại không trùng |
| T7 | App 05 · Hạn mức công nợ (CRM, Bán hàng) | Chưa làm | Vượt hạn mức ⇒ thẻ đỏ + luật cảnh báo |
| T8 | App 06 · Khảo sát NPS hội viên (Gym) | Chưa làm | Sau 30 ngày gửi link; điểm NPS trên hồ sơ |
| T9 | App 07 · Xuất công tháng sang phần mềm lương (Nhân sự) | Chưa làm | Tệp nhập được, số khớp báo cáo |
| T10 | App 08 · InBody vào hồ sơ hội viên (Gym) | Chưa làm | Đo xong ⇒ 2 phút sau có dòng mới |
| T11 | App 09 · Vận đơn GHTK một bấm (Bán hàng) | Chưa làm | Trạng thái giao về đơn trong 10 phút |
| T12 | App 10 · Ticket Jira từ hội thoại (Chat, CRM) | Chưa làm | Jira Done ⇒ thẻ đổi trong 5 phút |

"Check xanh" của mọi app: `nextx app check` đạt (thẻ P95 < 1,5 s, lỗi < 2 %), gọi không vé ⇒ 401, chạy lại không sinh bản ghi thứ hai, gỡ app ⇒ xoá dữ liệu công ty đó.

## Đã làm được gì

### T1 — thông đường với nền tảng (04/12/2026)
- Tạo app OAuth trên cổng nhà phát triển, công ty thử loại Developer workspace.
- `nextx app validate` / `deploy` / `dev` (đường hầm về máy) ⇒ thẻ mẫu hiện ở cột trái hồ sơ khách.
- Thứ tự đúng (đã đo): công ty Developer workspace → `app link` → `app deploy` → máy chủ + đường hầm → `app dev`.

### T2 — khung dùng chung (07/12/2026)
Khung lo phần mọi app đều cần, để mỗi app chỉ còn viết nghiệp vụ:

| Phần | Làm gì |
|---|---|
| Vé ngữ cảnh | Kiểm JWT ES256 NextX ký (JWKS công khai, `aud` = client id, hạn 60 s); sai ⇒ 401 |
| Token theo công ty | `client_credentials` + `workspace_id`, giữ trong bộ nhớ tới 60 s trước hạn, gộp lời xin trùng, 401 ⇒ xin lại một lần |
| ⚡ Hành động | Bắt buộc `Idempotency-Key`; chạy đúng một lần dù NextX thử lại (1, 5, 30 phút); lỗi nghiệp vụ ⇒ 422 kèm câu báo người dùng đọc được |
| Webhook vòng đời | Kiểm chữ ký (Standard Webhooks), trả `endpoint.verification`, chống trùng; cài ⇒ ghi công ty; gỡ ⇒ quên token; yêu cầu xoá dữ liệu ⇒ xoá mọi bảng của app theo công ty |
| Thẻ | Khối theo schema công khai; tự cắt ≤ 40 khối, ≤ 32 KB, ttl ≤ 300; quá 2,5 s ⇒ thẻ lỗi có nút tải lại thay vì để NextX báo timeout |
| Trang trong khung (App Bridge v2) | Trang cài đặt/page/hộp thoại: mở lần đầu không vé ⇒ trang khởi động xin vé qua `@nextxai/app-bridge@2` rồi tải lại kèm header `x-nextx-session` (vé không nằm trên URL); trang gọi API của app bằng `nxApi` (vé mới mỗi lần); giao diện NextX sáng/tối bằng bộ `app-bridge/ui`; `nxToast`, `nxClose`. Bridge 1 (`?nx_ticket=`) vẫn nhận |
| CSDL | Kiểu SQLite: `sql.js` (máy, test) hoặc Cloudflare D1; mọi bảng có `workspace_id` |
| An toàn | Nhật ký JSON tự che SĐT, email, token; AES-GCM cho bí mật của khách; ký trạng thái biểu mẫu |

**Đo trên sandbox (07/12/2026)** bằng app mẫu `mau`:

| Kiểm | Kết quả |
|---|---|
| Thẻ trong hồ sơ khách: vé thật ⇒ token theo công ty ⇒ đọc tên khách qua SDK ⇒ đếm lượt theo công ty | Hiện đúng; 368–1 538 ms khi đã có token (lần đầu 2 660 ms do tải khoá + xin token) |
| ⚡ gọi từ luật tự động (kích hoạt hẹn giờ) | Chạy đúng một lần, ghi 1 dòng; `app logs`: `automation.action ok 1166 ms` |
| Xác thực lời gọi ⚡ (tài liệu chưa nói) | NextX gửi vé ngữ cảnh ở `Authorization: Bearer`; `Idempotency-Key` dạng `auto:<mã luật>:<mã lượt chạy>` |

### Khung — App Bridge v2 (07/12/2026, sau T2)
Trang trong khung NextX (cài đặt, page, hộp thoại) dùng `@nextxai/app-bridge@2`. **Đo trên sandbox** bằng nút "Cài lời chào (app mẫu)" trong menu "…" của hồ sơ khách:

| Kiểm | Kết quả |
|---|---|
| NextX mở hộp thoại | URL có `nx_bridge=2`, **không có vé** trên URL |
| Trang khởi động ⇒ xin vé ⇒ tải lại kèm `x-nextx-session` | Trang hiện đủ (Network: `settings` 200 document ⇒ 200 fetch) |
| Lưu bằng `nxApi` (vé ở `Authorization: Bearer`) | 200, thông báo của NextX "Đã lưu cài đặt"; thẻ ở hồ sơ hiện lời chào mới |

Lưu ý khi chạy thử: `nextx app dev` chỉ chuyển thẻ và ⚡ qua đường hầm; trang trong khung do trình duyệt tải thẳng URL của bản khai. Thử trang thì deploy bản khai tạm trỏ đường hầm:
```powershell
node scripts/ban-khai-dev.mjs <app> https://<đường-hầm>.trycloudflare.com   # ghi .dev/<app>.nextx.app.json, phiên bản theo giờ
nextx --sandbox app deploy .dev\<app>.nextx.app.json --client <client_id>
```

### Luồng một lời gọi thẻ
```mermaid
sequenceDiagram
  participant U as Người dùng NextX
  participant N as NextX
  participant A as Dịch vụ này
  U->>N: mở hồ sơ khách
  N->>A: POST /<app>/cards/... (vé ngữ cảnh)
  A->>A: kiểm vé (JWKS, aud, hạn)
  A->>N: token công ty (client_credentials, có bộ nhớ đệm)
  A->>N: GET API (qua @nextxai/sdk)
  A-->>N: khối thẻ (≤ 2,5 s)
  N-->>U: thẻ trong cột trái
```

## Cấu trúc
```
apps/<app>/nextx.app.json     bản khai từng app
src/core/                     khung dùng chung
  ticket.ts    kiểm vé ngữ cảnh
  nextx.ts     token theo công ty + client @nextxai/sdk; raw() cho đường ngoài openapi
  app.ts       webhook vòng đời, route thẻ, route ⚡ chống trùng, route trang + API trang, cài đặt theo công ty
  bridge.ts    App Bridge v2: trang khởi động, hàm dùng chung trong trang (nxApi, nxToast, nxClose)
  html.ts      khung HTML trang app (nạp bridge + bộ giao diện), esc()
  blocks.ts    khối thẻ; thẻ rỗng/lỗi; giới hạn kích thước
  idem.ts      chạy đúng một lần theo Idempotency-Key
  store.ts     sql.js · D1; xoá dữ liệu theo công ty
  secure.ts    ký trạng thái, AES-GCM
  format.ts    tiền VND, %, ngày giờ Việt Nam
  log.ts       nhật ký JSON có che dữ liệu
src/apps/<app>/               mã riêng từng app; đăng ký ở src/apps/index.ts
src/node.ts · src/worker.ts   chạy trên máy (Node) · Cloudflare Workers
db/*.sql                      lược đồ, chạy lần lượt, idempotent
test/                         vitest; test/fixtures = schema công khai tải 07/12/2026
```
App `mau` chỉ để kiểm khung, không tính vào 10 app.

## Chạy trên máy
Cần Node ≥ 20, `@nextxai/cli` (`npm i -g @nextxai/cli`), đã `nextx login --sandbox`.
```powershell
npm ci
npm run check                      # kiểm kiểu + 40 test
Copy-Item .env.example .env        # điền khoá app; nhập bí mật bằng Read-Host -AsSecureString, không dán vào chat/log
npm run dev                        # http://127.0.0.1:3000 ; /health liệt kê app có đủ khoá
```
Cửa sổ thứ hai, cho NextX sandbox gọi về máy:
```powershell
nextx --sandbox app deploy apps\<app>\nextx.app.json --client <client_id>
nextx --sandbox app dev --port 3000 --client <client_id>
```
Kiểm: `nextx --sandbox app preview card:<surface>:1 --record <mã>` · `nextx --sandbox app logs --client <client_id>`.

Biến môi trường mỗi app: `<APP>_CLIENT_ID`, `<APP>_CLIENT_SECRET`, `<APP>_WEBHOOK_SECRET` (khoá `whsec_` hiện một lần khi deploy bản khai có webhook). Thiếu một trong ba ⇒ app không được nạp.

## Thêm một app mới
1. `apps/<app>/nextx.app.json` — bản khai (kiểm bằng test schema + `nextx app validate`).
2. `src/apps/<app>/index.ts` — `AppDef` gồm `routes` (dùng `cardRoute`, `actionRoute`, `pageRoute` + `pageApiRoute` cho trang trong khung), `tables`, tuỳ chọn `onEvent`, `jobs`. Có trang ⇒ bản khai thêm `embed: { origins, bridge: 2 }`.
3. `db/<nn>_<app>.sql` — bảng có cột `workspace_id`.
4. Đăng ký ở `src/apps/index.ts`; test trong `test/<app>.test.ts` (vé sai, chạy lại, hai công ty, xoá dữ liệu).

## Quy trình git
- `develop` là nhánh chính; chỉ tiến bằng PR có CI xanh.
- Mỗi việc một nhánh: `git switch -c feat/<việc> develop` (vd `feat/app01-hoa-hong`); sửa lỗi `fix/<việc>`.
- Commit: `feat(<phạm vi>): <mô tả>` — phạm vi `khung`, `mau`, `app01`…; cũng dùng `fix`, `test`, `docs`, `ci`.
- Trước khi mở PR: `npm run check` đạt; có bằng chứng chạy sandbox; diff chỉ chứa tệp của việc; đã đọc `git diff --staged`.
- Gộp **Squash and merge**, xoá nhánh sau khi gộp. Trạng thái: Chưa làm → ⏳ Đang làm → 🟡 Chờ duyệt (có bằng chứng) → ✅ Xong (mentor xác nhận). **Mỗi PR xong một task cập nhật bảng Tiến độ và mục "Đã làm được gì" của README.**

## Luật
- Chỉ sandbox (`NEXTX_API_URL=https://api-dev.nextx.vn` là mặc định). Không công ty thật, không prod.
- Không commit `.env`, không in vé/token/secret ra nhật ký; CI quét chuỗi giống bí mật.
- Khác biệt giữa khách nằm ở cài đặt theo công ty, không rẽ nhánh code theo khách.
- App có quyền `gym.*` tạo ở cổng nhà phát triển Gym Master, không ở cổng NextX.
