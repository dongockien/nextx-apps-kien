-- App 10 "Ticket Jira từ hội thoại". Chỉ lưu mã ticket và nơi tạo; không lưu nội dung hội thoại.
CREATE TABLE IF NOT EXISTS jira_ticket (
  workspace_id    TEXT NOT NULL,
  issue_key       TEXT NOT NULL,          -- vd KAN-12
  conversation_id TEXT NOT NULL,
  contact_id      TEXT,
  tieu_de         TEXT NOT NULL,
  trang_thai      TEXT,                   -- trạng thái Jira lần đọc gần nhất (để biết khi nào ghi lại trường hội thoại)
  nguoi_tao       TEXT NOT NULL,          -- id người dùng NextX
  tao_luc         TEXT NOT NULL,
  PRIMARY KEY (workspace_id, issue_key)
);
CREATE INDEX IF NOT EXISTS jira_ticket_hoi_thoai ON jira_ticket (workspace_id, conversation_id, tao_luc);
CREATE INDEX IF NOT EXISTS jira_ticket_khach ON jira_ticket (workspace_id, contact_id, tao_luc);
