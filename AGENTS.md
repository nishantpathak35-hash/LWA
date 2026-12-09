<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

<!-- BEGIN:project-operational-constraints -->
# Deployment & Cost Constraints (Free Tier Only)

- **Vercel Hobby (Free) + Turso Free + Cloudinary Free**: Every feature, API, cron, and frontend update MUST be designed to stay within free-tier limits:
  - **Cron limit**: Vercel Hobby allows at most 2 daily crons (`vercel.json` already uses `2/2`: `/api/cron/backup` and `/api/cron/hrms-reminders`). Never add a 3rd cron; consolidate into existing ones if needed.
  - **Payload & Execution**: Keep serverless request/response bodies under `4.5 MB` and avoid heavy long-running loops; offload files/images to Cloudinary instead of storing base64 blobs in Turso SQLite.
  - **DB & Polling**: Never add startup migrations, unindexed full-table scans, or aggressive background polling; keep sync throttled/on-demand (`visibilitychange` / `10m+` idle-guarded).
- **Daily Backup**: Maintain an automated daily backup (`/api/cron/backup` -> Google Drive / external storage) and never remove or break daily backup scheduling when updating the app.
<!-- END:project-operational-constraints -->
