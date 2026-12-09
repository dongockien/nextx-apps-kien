# Nghiệm thu — App 10 · Ticket Jira từ hội thoại

Theo bảng nghiệm thu của plan (Phụ lục D). Ngày 09/12/2026, công ty thử. Ảnh không đặt ở đây vì repo công khai; ảnh đính kèm trên công cụ task.

| Nhóm | Mục | Trạng thái | Bằng chứng |
|---|---|---|---|
| Ý tưởng | Kiểm không trùng lõi | Đạt | `../docs/bao-cao.md` mục Bài toán |
| An toàn | Bảng quyền ↔ lời gọi | Đạt | Mục 1 |
| An toàn | Không vé / vé sai ⇒ 401 | Đạt | Test tự động, mục 2 |
| An toàn | Hai công ty không thấy dữ liệu của nhau | Đạt | Test tự động, mục 2 |
| An toàn | Không gọi địa chỉ tuỳ ý (chỉ `*.atlassian.net`) | Đạt | Test tự động |
| An toàn | Lịch sử mã không có bí mật | Đạt | Mục 3 |
| An toàn | Mẫu nhật ký đã che | Đạt | Mục 4 |
| Kỹ thuật | `nextx app check` | Đạt, 3 cảnh báo (0 ảnh; chưa đủ 20 lượt gọi thẻ) | `../docs/bao-cao.md` |
| Kỹ thuật | Bấm hai lần ⇒ một ticket | Đạt | Test tự động |
| Kỹ thuật | Lỗi Jira từng mã | Đạt | Test tự động |
| Kỹ thuật | Test | Đạt | 78/78 (17 test App 10) |
| Trải nghiệm | Wireframe 4 trạng thái, web và điện thoại | Đạt | `../docs/wireframe.html` (vẽ sau khi làm) |
| Trải nghiệm | Ảnh sandbox đặt cạnh wireframe | Một phần | Rỗng, có dữ liệu, hộp thoại, cài đặt: đã chụp; đang tải, lỗi, hồ sơ khách, điện thoại: chưa |
| Trải nghiệm | Chuẩn giao diện NextX (bộ UI công khai) | Đạt | Hộp thoại không bridge vẫn dùng bộ UI NextX (sửa trong khung dùng chung) |
| Câu nghiệm thu | Tạo ticket 1 bấm | Đạt | KAN-4, KAN-5 |
| Câu nghiệm thu | Jira Done ⇒ thẻ đổi trong 5 phút | Đạt | ~18 giây (KAN-4, 09/12 11:32); thiết kế tối đa ~2 phút (nhớ 60 s + thẻ ttl 60 s) |
| Vòng đời | Gỡ app ⇒ xoá dữ liệu công ty đó | Đạt (test) | Test khung; gỡ trên sandbox: không áp dụng (giai đoạn này) |
| Vòng đời | Video 2 phút | Không áp dụng (giai đoạn này) | Ảnh nghiệm thu đủ thay thế |

## 1. Quyền ↔ lời gọi
| Quyền | Dùng ở | Nếu thiếu |
|---|---|---|
| `comm.conversations.view` | `GET /comm/conversations/{id}`, `/messages` | Không gợi ý được tiêu đề/mô tả; không kiểm được hội thoại thuộc công ty |
| `comm.conversations.handle` | `PATCH /comm/conversations/{id}/app-fields` | Không ghi được mã ticket lên hội thoại |
| `crm.contacts.view` | Lối vào `crm.contact.more`, thẻ hồ sơ khách | — |
| `crm.contacts.edit` | `POST /crm/contacts/{id}/app-events` | Không ghi được dòng thời gian khách |

Dịch vụ ngoài duy nhất: Jira Cloud của chính công ty, site do công ty nhập (chỉ nhận `*.atlassian.net`).

## 2. Test tự động liên quan an toàn (`test/jira-ticket.test.ts`)
| Test | Kết quả |
|---|---|
| API token lưu mã hoá, không trả lại token | Đạt |
| Đổi site/email mà không nhập token mới | Từ chối |
| Site `169.254.169.254`, `cty.atlassian.net.evil.com`, `jira.cty.vn` | Từ chối |
| Công ty B tạo ticket vào hội thoại của công ty A | 422 "Không thấy hội thoại này", Jira không bị gọi |
| Thẻ công ty B không thấy ticket của công ty A | Đạt |
| Vé hộp thoại giả / hết hạn (16 phút) / ký khoá khác | 401 |
| Mô tả bỏ ghi chú nội bộ | Đạt |

## 3. Quét bí mật
Tìm trong mã sắp gộp: khoá webhook (`whsec_…`), API token Atlassian (`ATATT…` thật), App Secret: 0 kết quả (09/12). Token giả trong test có chữ `gia-khong-phai-that`. Bí mật chỉ nằm trong `.env` (đã `.gitignore`) và trong cơ sở dữ liệu máy (đã mã hoá).

## 4. Mẫu nhật ký
```
{"level":"info","msg":"thẻ","app":"jira-ticket","ws":"xxxxxxxx-…","ms":540,"keys":"surface,extension,locale,record,action","ctx":"jti,ws,uid,locale,surface,scopes,record,ver,nbf,exp,iss,aud"}
{"level":"info","msg":"đã tạo ticket Jira","app":"jira-ticket","ws":"xxxxxxxx-…","key":"KAN-5"}
{"level":"info","msg":"trang: khởi động bridge","app":"jira-ticket","path":"/jt/settings","q":"nx_origin,…"}
```
Nhật ký không ghi nội dung hội thoại, tiêu đề ticket, email hay token; chỉ ghi tên trường (không giá trị) khi chẩn đoán.

## 5. Chưa làm, bổ sung khi được yêu cầu
- Gắn một hội thoại mẫu với khách CRM để chụp thẻ hồ sơ khách và dòng thời gian.
- Ảnh trạng thái đang tải, lỗi; điện thoại 360 px.
