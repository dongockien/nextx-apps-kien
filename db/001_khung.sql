-- Bảng chung của khung (SQLite / D1). Mọi lệnh idempotent: chạy lại không lỗi.

-- Sổ cài đặt: một dòng mỗi (app, công ty). settings = JSON cấu hình riêng của công ty (khác biệt giữa khách nằm ở đây, không ở code).
CREATE TABLE IF NOT EXISTS installs (
  app          TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  installed_at TEXT NOT NULL,
  removed_at   TEXT,
  settings     TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (app, workspace_id)
);

-- Webhook đã nhận (theo webhook-id) — NextX giao lại khi không nhận 2xx; lần trùng bỏ qua.
CREATE TABLE IF NOT EXISTS webhook_seen (
  app          TEXT NOT NULL,
  event_id     TEXT NOT NULL,
  workspace_id TEXT,
  seen_at      TEXT NOT NULL,
  PRIMARY KEY (app, event_id)
);

-- Kết quả hành động ⚡ theo Idempotency-Key (NextX giữ nguyên khoá qua các lần thử lại 1, 5, 30 phút).
CREATE TABLE IF NOT EXISTS idem (
  app          TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  key          TEXT NOT NULL,
  status       TEXT NOT NULL,          -- running | done
  result       TEXT,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (app, workspace_id, key)
);
