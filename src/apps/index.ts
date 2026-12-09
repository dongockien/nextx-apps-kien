import type { AppDef } from '../core/app.js'
import { baoSlack } from './bao-slack/index.js'
import { jiraTicket } from './jira-ticket/index.js'
import { donSheet } from './don-sheet/index.js'
import { mau } from './mau/index.js'

/** Danh sách app của dịch vụ. Thêm app mới: tạo apps/<name>/nextx.app.json + src/apps/<name>/index.ts, rồi thêm vào đây. */
export const APPS: AppDef[] = [mau, baoSlack, jiraTicket, donSheet]
