# Nghiệm thu — App 03 · Báo Slack khi khách VIP nhắn tin

Theo bảng nghiệm thu của plan (Phụ lục D). Ngày 09/12/2026, công ty thử. Ảnh và video không đặt ở đây vì repo công khai; ảnh đính kèm trên công cụ task.

| Nhóm | Mục | Trạng thái | Bằng chứng |
|---|---|---|---|
| Ý tưởng | Phiếu ý tưởng, kiểm không trùng lõi | Đạt | Plan T0 (App 03); tài liệu công khai không có tích hợp Slack |
| An toàn | Bảng quyền ↔ lời gọi | Đạt | Mục 1 |
| An toàn | Không vé ⇒ 401, chữ ký webhook sai ⇒ 401 | Đạt | Test tự động, mục 2 |
| An toàn | Hai công ty không thấy dữ liệu của nhau | Đạt | Test tự động, mục 2 |
| An toàn | Lịch sử mã không có bí mật | Đạt | Mục 3 |
| An toàn | Mẫu nhật ký đã che | Đạt | Mục 4 |
| Kỹ thuật | `nextx app check` | Đạt, 1 cảnh báo (0 ảnh giới thiệu) | `../docs/bao-cao.md` |
| Kỹ thuật | Chạy lại không sinh bản ghi thứ hai | Đạt | Test tự động + đo sandbox |
| Kỹ thuật | Lỗi tạm, lỗi dữ liệu | Đạt | Test tự động |
| Kỹ thuật | CI | Đạt | 61/61 test, CI xanh khi gộp |
| Trải nghiệm | Wireframe 4 trạng thái, web và điện thoại | Đạt | `../docs/wireframe.html` (vẽ sau khi làm) |
| Trải nghiệm | Ảnh sandbox đặt cạnh wireframe | Một phần | Có dữ liệu và rỗng: đã chụp; đang tải, lỗi, điện thoại: chưa chụp |
| Vòng đời | Video 2 phút | Chưa làm | — |
| Vòng đời | Gỡ app ⇒ xoá dữ liệu công ty đó | Một phần | Test tự động đạt; chưa thử gỡ trên sandbox |

## 1. Quyền ↔ lời gọi
| Quyền xin | Dùng ở | Nếu thiếu |
|---|---|---|
| `crm.contacts.view` | `GET /api/v1/crm/contacts/{id}`, đọc `tags[].name` và `tier` | Không nhận diện được VIP |
| `comm.conversations.handle` | Đăng ký webhook `message.received`; app không gọi API chat nào | NextX từ chối bản khai `[đo 09/12]` |

App không gọi API ghi nào vào NextX. Dịch vụ ngoài duy nhất là Incoming Webhook của Slack, dùng URL do công ty tự dán.

## 2. Test tự động liên quan an toàn (`test/bao-slack.test.ts`)
| Test | Kết quả |
|---|---|
| Lưu cài đặt không vé | 401 |
| Webhook chữ ký sai | 401, không xử lý |
| Công ty B chưa nối Slack không nhận báo của công ty A | Đạt |
| URL Slack lưu mã hoá; trang chỉ hiện 4 ký tự cuối | Đạt |
| Nhật ký không lưu nội dung tin | Đạt |
| Công ty yêu cầu xoá dữ liệu ⇒ xoá nhật ký, giãn cách, URL Slack của công ty đó | Đạt |

## 3. Quét bí mật
Lệnh `git log -p --all` trên mọi nhánh, tìm khoá webhook (`whsec_…`), URL Slack thật (`hooks.slack.com/services/T…`), token Slack, App Secret: 0 kết quả (09/12). Bí mật chỉ nằm trong `.env` ở máy, tệp này đã nằm trong `.gitignore`.

## 4. Mẫu nhật ký
```
{"level":"info","msg":"tin nhắn đã xử lý","svc":"nextx-apps-kien","app":"bao-slack","ws":"xxxxxxxx-****-****-****-********xx","message_id":"…"}
{"level":"warn","msg":"tin nhắn thiếu messageId, bỏ qua","app":"bao-slack","ws":"…","event":"evt_…","keys":"id,message","dataKeys":"object"}
{"level":"warn","msg":"webhook bị từ chối","app":"bao-slack","reason":"thiếu header webhook-id / webhook-timestamp / webhook-signature"}
```
Nhật ký không ghi nội dung tin, tên khách, số điện thoại hay URL Slack. Mã công ty được che một phần.

## 5. Chưa làm, bổ sung khi được yêu cầu
- Video 2 phút theo câu nghiệm thu.
- Gỡ app trên sandbox để kiểm `app.data_erasure_requested` thật.
- Ảnh sandbox cho các trạng thái đang tải, lỗi và màn điện thoại 360 px.
