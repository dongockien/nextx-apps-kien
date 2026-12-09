-- App 03 "Báo Slack khách VIP". Không lưu nội dung tin nhắn — chỉ kết quả từng lượt.
CREATE TABLE IF NOT EXISTS bao_slack_nhat_ky (
  workspace_id    TEXT NOT NULL,
  message_id      TEXT NOT NULL,
  conversation_id TEXT,
  contact_id      TEXT,
  ket_qua         TEXT NOT NULL,          -- da_gui | khong_vip | gan_day | loi_url | chua_cai
  luc             TEXT NOT NULL,
  PRIMARY KEY (workspace_id, message_id)
);
CREATE INDEX IF NOT EXISTS bao_slack_nhat_ky_luc ON bao_slack_nhat_ky (workspace_id, luc);

-- Lần báo gần nhất theo hội thoại (giãn cách, tránh dội kênh Slack khi khách nhắn liên tục).
CREATE TABLE IF NOT EXISTS bao_slack_hoi_thoai (
  workspace_id    TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  gui_luc         TEXT NOT NULL,
  PRIMARY KEY (workspace_id, conversation_id)
);
