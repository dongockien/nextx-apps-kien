-- App mẫu "mau" (kiểm khung, không tính vào 10 app).
CREATE TABLE IF NOT EXISTS mau_luot (
  workspace_id    TEXT NOT NULL,
  record_id       TEXT NOT NULL,
  so_lan          INTEGER NOT NULL DEFAULT 0,
  nguoi_xem_cuoi  TEXT,
  luc             TEXT NOT NULL,
  PRIMARY KEY (workspace_id, record_id)
);

CREATE TABLE IF NOT EXISTS mau_ghi_nhan (
  workspace_id    TEXT NOT NULL,
  idem_key        TEXT NOT NULL,
  contact_id      TEXT,
  luc             TEXT NOT NULL,
  PRIMARY KEY (workspace_id, idem_key)
);
