# Báo cáo bài — App 04 · Đơn bán từ Google Sheet

Ngày 09/12/2026 · công ty thử (sandbox) · bản khai `don-sheet` · mã nguồn nhánh `develop`

## Tóm tắt
- Shop gõ đơn vào **một Google Sheet chung**. Mỗi phút app đọc Sheet và tự tạo **đơn bán Nháp** trong NextX: tìm khách theo SĐT, lấy hàng theo mã hàng. Nhiều dòng cùng Mã đơn được gộp thành một đơn nhiều mặt hàng.
- **Chạy trọn vòng trên công ty thử:** Sheet 4 dòng ⇒ tạo SO00002 (DH-001) và SO00003 (DH-002, 2 mặt hàng). DH-003 thiếu SĐT bị báo "Dòng 5: thiếu SĐT". Đơn có sau **khoảng 1,5 phút** kể từ lúc bật (yêu cầu ≤ 5 phút).
- **Không tạo trùng:** Mã đơn đã xử lý nằm trong bảng của app. NextX còn tự chống trùng theo `externalOrderId = gs:<Mã đơn>`: đo trên sandbox, gửi lại thì trả về đúng đơn cũ.
- `nextx app check`: Đạt, còn 3 cảnh báo: 0 ảnh giới thiệu; chưa đủ 20 lượt gọi thẻ để tính P95 và tỉ lệ lỗi.
- **Chưa làm:** thử trên điện thoại thật (đã kiểm khổ 360 px trên trình duyệt máy).
- **Nền tảng chặn:** thẻ `sales.order.sidebar` không hiện vì màn đơn không có cột phải (G-33); hộp thoại hiện sáng vì bridge báo sai theme (G-32).

## Bài toán
| Vào | Ra |
|---|---|
| Nhân viên thêm dòng đơn vào Sheet (Mã đơn, Tên khách, SĐT, Mã hàng, Số lượng; tuỳ chọn Ngày, Đơn giá, Địa chỉ giao, Ghi chú) | Đơn bán Nháp trong NextX. Ghi chú đơn có "Tạo từ Google Sheet, dòng …" |
| Dòng thiếu hoặc sai | Không tạo đơn. Trang kết quả ghi số dòng kèm lý do tiếng Việt; sửa xong thì lần đọc sau tự tạo |

**Không trùng lõi:** tài liệu công khai và openapi không có tích hợp Google Sheet. Các app NextX có sẵn không tạo đơn từ Sheet `[nguồn, kiểm 09/12]`. Lõi có API "Đẩy đơn từ hệ thống ngoài", và app dùng chính API này.

## Khối nền tảng đã dùng
| Khối | Dùng để | Quyền |
|---|---|---|
| `POST /sales/open/orders` | Tạo đơn, chống trùng theo `externalOrderId` | `sales.orders.create` |
| `GET /sales/open/sources` | Danh mục "Nguồn" để chọn (trống thì không gắn) | `sales.orders.create` |
| `GET /sales/open/products?search=` | Nút Kiểm báo trước mã hàng không có | `sales.products.view` |
| Thẻ `sales.order.sidebar` | "Đơn từ Google Sheet": Mã đơn Sheet, dòng, nút mở Sheet | `sales.orders.view` |
| Hành động `crm.contact.more` + trang `settings.app` | Cài đặt và trang kết quả (chuyển trang trong khung) | — |
| Việc định kỳ của khung (Node `setInterval`, Worker Cron) | Đọc Sheet mỗi phút | — |
| Google Sheets API v4, tài khoản dịch vụ của app (JWT RS256 bằng WebCrypto) | Đọc Sheet khách chia sẻ quyền Xem | `spreadsheets.readonly` |

## Câu nghiệm thu
"Thêm dòng Sheet ⇒ đơn có trong 5 phút, chạy lại không tạo trùng."

| Bước trên công ty thử | Kết quả `[đo 09/12]` |
|---|---|
| Đo bằng token app trước khi viết mã (D1–D7) | Tạo đơn 201; gửi lại 200 `idempotentReplay`; không gửi đơn giá thì lấy giá NextX; mã hàng sai 404; `paidAmount` 403; nguồn ngoài danh mục 422; tài khoản dịch vụ đọc Sheet 200 |
| Cài đặt › Kiểm (bỏ "Chỉ lấy đơn mới") | "4 dòng · 3 Mã đơn · sẽ tạo 2 đơn · 1 lỗi: Dòng 5: thiếu SĐT" |
| Bật đồng bộ 14:52:46 | Toast NextX "Đã bật đồng bộ" |
| Lần đọc 14:53:14 | DH-001, DH-002 "đang chờ" (chưa đứng yên đủ hai lần đọc); DH-003 "lỗi" |
| Lần đọc 14:54:14 | SO00002: Trà sữa ×2 = 50 000 ₫ (giá NextX). SO00003: Cà phê ×1 @20 000 (giá Sheet) + Bánh flan ×3 = 56 000 ₫. Ngày 09/12 giờ VN. Ghi chú "Giao chiều · Tạo từ Google Sheet, dòng 3–4" |
| Trang kết quả | DH-001 và DH-002 "Đã tạo" kèm mã đơn; DH-003 "Lỗi · Dòng 5: thiếu SĐT" |
| Đọc thêm nhiều lần | Không có đơn thứ hai |

## Kết quả `nextx app check` (09/12)
| Mục | Kết quả |
|---|---|
| Bản khai, tagline, email hỗ trợ, chính sách riêng tư HTTPS, iframe HTTPS, webhook xoá dữ liệu | Đạt |
| Ảnh giới thiệu | Cảnh báo: 0 |
| Thẻ P95 < 1,5 s, lỗi < 2 % | Cảnh báo: 0/20 lượt gọi. Thẻ chỉ đọc bảng của app, không gọi NextX hay Google |
| Kết luận CLI | "Đạt — sẵn sàng xin công bố" |

## Chống trùng và lỗi
| Tình huống | Xử lý | Kiểm |
|---|---|---|
| Đọc nhiều lần / bấm "Đồng bộ ngay" liên tục / khởi động lại máy chủ | Mã đơn đã tạo không gửi lại; NextX chống trùng theo `externalOrderId` | Test + sandbox |
| Đang gõ dở đơn nhiều dòng | Chỉ tạo khi nội dung nhóm dòng **giữ nguyên qua hai lần đọc** (≥ 1 phút) | Test |
| Dòng sai (thiếu cột, SĐT, số lượng chữ, ngày sai) | Lỗi theo dòng; không gọi NextX; tự thử lại khi dòng được sửa | Test + sandbox |
| NextX từ chối (mã hàng không có…) | Lưu câu lỗi của NextX (đã che số dài); không thử lại tới khi dòng được sửa | Test |
| NextX 5xx / 429 / mạng | Giữ "đang chờ", lần sau thử lại | Test |
| Sheet bị bỏ chia sẻ / sai tab / thiếu cột | Câu lỗi tiếng Việt kèm email cần chia sẻ, hiện trên trang | Test |
| Bật lần đầu khi Sheet đã có đơn cũ | Mặc định "Chỉ lấy đơn thêm từ bây giờ": Mã đơn đang có bị đánh dấu bỏ qua | Test |
| Quá nhiều đơn mới cùng lúc | Tối đa 20 đơn mỗi lần đọc mỗi công ty; phần còn lại lần sau | Test |
| Google Sheet bỏ số 0 đầu SĐT (`900000411`) | Tự thêm lại số 0 cho 9 số đầu 3/5/7/8/9 `[đo: ảnh Sheet]` | Test |

## Dữ liệu và an toàn
- App lưu: link Sheet, tên tab, nguồn đơn; theo từng Mã đơn: số dòng, dấu vân tay (băm), trạng thái, câu lỗi, mã đơn NextX.
- App **không lưu** tên, SĐT, địa chỉ khách: đọc từ Sheet rồi gửi thẳng sang NextX (có test kiểm).
- Khoá tài khoản dịch vụ Google là khoá của **nhà phát triển app**. Nằm ngoài repo, chỉ đọc vào bộ nhớ (Node: tệp ngoài repo; Worker: secret). Khách chỉ chia sẻ quyền Xem.
- Gỡ app / yêu cầu xoá dữ liệu ⇒ xoá `don_sheet_dong`, `don_sheet_tinh_trang` của công ty đó (test).

## Góp ý nền tảng phát sinh
| Mã | Nội dung |
|---|---|
| G-30 | `POST /sales/open/orders`, `/open/branches`, `/open/sources`: openapi ghi `x-auth` chỉ `api_key`, nhưng token app gọi được (giống G-25) |
| G-31 | `paidAmount` cần quyền `sales.orders.payment` (403), tài liệu không nói; đơn tạo qua Open API ở trạng thái `DRAFT` cũng không được nói |
| G-32 | NextX đang tối nhưng `context().theme` trả `light` |
| G-33 | Màn đơn bán mở trong danh sách, không có cột phải ⇒ thẻ đơn không hiện |
| D4 | Trang `nav.sales` không hiện trong menu Bán hàng của NextX AI CRM; mỗi app chỉ được một action trên `crm.contact.more` ⇒ trang kết quả mở từ hộp thoại cài đặt |

## Số giờ
~3 giờ: đo + thiết kế + wireframe 0,5 giờ, mã + 24 test 1,5 giờ, deploy + nghiệm thu 1 giờ.
