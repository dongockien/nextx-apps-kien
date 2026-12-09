-- App 04 "Đơn từ Google Sheet". Chỉ lưu Mã đơn của shop, số dòng, dấu vân tay nội dung, kết quả.
-- KHÔNG lưu tên, SĐT, địa chỉ khách (đọc từ Sheet rồi gửi thẳng sang NextX).
CREATE TABLE IF NOT EXISTS don_sheet_dong (
  workspace_id TEXT NOT NULL,
  ma_don       TEXT NOT NULL,          -- Mã đơn shop tự đặt trong Sheet
  dong         TEXT NOT NULL,          -- vd "3–4"
  van_tay      TEXT NOT NULL,          -- băm nội dung nhóm dòng: đổi ⇒ chờ đứng yên lại
  trang_thai   TEXT NOT NULL,          -- cho | loi | da_tao | bo_qua
  ly_do        TEXT,                   -- câu lỗi tiếng Việt (đã che số dài)
  order_id     TEXT,
  order_code   TEXT,
  sua_sau      INTEGER NOT NULL DEFAULT 0, -- dòng bị sửa sau khi đã tạo đơn
  cap_nhat     TEXT NOT NULL,
  PRIMARY KEY (workspace_id, ma_don)
);
CREATE INDEX IF NOT EXISTS don_sheet_dong_moi ON don_sheet_dong (workspace_id, cap_nhat);
CREATE INDEX IF NOT EXISTS don_sheet_dong_don ON don_sheet_dong (workspace_id, order_id);

-- Tình trạng lần đọc gần nhất của mỗi công ty (một dòng / công ty).
CREATE TABLE IF NOT EXISTS don_sheet_tinh_trang (
  workspace_id TEXT PRIMARY KEY,
  doc_luc      TEXT,                   -- lần đọc Sheet thành công gần nhất
  loi_doc      TEXT,                   -- lỗi đọc Sheet gần nhất (null = đang ổn)
  loi_luc      TEXT,
  dong_khong_ma TEXT                   -- JSON: số các dòng có dữ liệu nhưng thiếu Mã đơn
);
