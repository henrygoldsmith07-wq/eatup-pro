# EatUp Pro API Reference

REST API for the EatUp Pro local disk analyzer and cleanup tool.

**API version:** `1.2.0` (reported by `GET /api/v1/health`).

The repository also contains experimental `v8.x` research modules (`neural_cleaner.py`,
`quantum_optimizer.py`, `blockchain_nft.py`, `edge_iot_orchestrator.py`, and others).
They are **not** connected to the web UI or to this API; no endpoints are exposed for them.

## Base URL

```
Local default: http://127.0.0.1:5000
```

The server binds to `127.0.0.1` by default. Set `HOST` to change the bind address,
`PORT` to change the port, and `CORS_ORIGINS` (comma-separated) if a UI on another
origin needs access. `DEBUG=true` is refused on a non-loopback `HOST`.

## Authentication and request rules

- Every `/api/v1/*` endpoint except `GET /api/v1/health` requires the API key when
  the `API_KEY` environment variable is set. Send it in the `X-API-Key` header:

  ```http
  X-API-Key: your-key
  ```

  A missing or wrong key returns `401 {"error": "Unauthorized"}`.
- When `API_KEY` is unset, requests from local addresses are allowed and non-local
  requests are rejected with `403 {"error": "API_KEY is required for non-local requests"}`.
- `POST` endpoints require `Content-Type: application/json`; any other content type
  returns `415 {"error": "Content-Type must be application/json"}`. This also forces a
  CORS preflight, so another website open in the browser cannot trigger a write.
- While the server is bound to a loopback `HOST` (the default), the `Host` header must
  be `localhost`, `127.0.0.1`, or `[::1]`; other hostnames return `403` (DNS-rebinding guard).
- Responses carry `Content-Security-Policy`, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`.
- Errors use a single JSON object with an `error` string, for example
  `{"error": "Run a scan before cleaning up"}`. Unknown routes return
  `404 {"error": "Endpoint not found"}`; unexpected failures return
  `500 {"error": "Internal server error"}`.

## Health

### Check API health

```http
GET /api/v1/health
```

No API key is required. Response:

```json
{
  "status": "healthy",
  "version": "1.2.0",
  "timestamp": "2026-12-23T10:00:00.000000",
  "uptime_seconds": 42
}
```

## Scans

A scan runs in a background thread. Only one scan may run at a time. The latest
completed scan is saved to `data/scan_session.json` (override with
`EATUP_SESSION_PATH`) and restored after a server restart.

### Start a scan

```http
POST /api/v1/scan/start
```

Body (all fields optional):

```json
{
  "drive": "C:",
  "find_duplicates": true
}
```

- `drive` is a drive letter or folder path, at most 260 characters. UNC/network
  paths (`\\server\share`, `//server/share`) and `..` traversal segments are rejected.
- `find_duplicates` must be a boolean; it defaults to `true`.

Response:

```json
{
  "status": "starting",
  "message": "Started scanning C:",
  "scan_id": "0b6f0f5e-6f5a-4c1e-9d0e-2f6a1c9b7e11"
}
```

Errors: `400` for invalid `drive` or `find_duplicates`; `409` with the running
`scan_id` when a scan is already in progress.

### Get scan status

```http
GET /api/v1/scan/status/{scan_id}
```

Response:

```json
{
  "scan_id": "0b6f0f5e-6f5a-4c1e-9d0e-2f6a1c9b7e11",
  "status": "running",
  "progress": null,
  "phase": "walking",
  "files_scanned": 1200,
  "message": "Scanning: walking"
}
```

`status` is `running`, `complete`, `cancelled`, or `failed`. `phase` is `starting`,
`walking`, `hashing`, `saving`, or `cancelling`. `progress` is `100` only when the
scan is complete; otherwise it is `null` because the total file count is not known
in advance. Unknown ids return `404`.

### Cancel a running scan

```http
POST /api/v1/scan/cancel/{scan_id}
```

The scan id may also be sent in the body:

```http
POST /api/v1/scan/cancel
```

```json
{"scan_id": "0b6f0f5e-6f5a-4c1e-9d0e-2f6a1c9b7e11"}
```

The scan stops cooperatively at its next checkpoint and its status becomes
`cancelled`. No results are saved and no files are changed. Response:
`{"status": "cancelling", "scan_id": "..."}`. Unknown ids return `404`; a scan that
has already finished returns `409`.

### Get the latest scan

```http
GET /api/v1/scan/latest
```

Returns the serialized latest completed scan (see below), or `404` when no scan is
available. Useful for read-only dashboards that do not keep a scan id.

### Get scan results by id

```http
GET /api/v1/scan/results/{scan_id}
```

Results are kept only for the latest completed scan; any other id returns `404`.
Response shape (shared with `/api/v1/scan/latest`):

```json
{
  "drive": "C:",
  "scan_id": "0b6f0f5e-6f5a-4c1e-9d0e-2f6a1c9b7e11",
  "scan_date": "2026-12-23T10:00:00.000000",
  "total_used_gb": 412.5,
  "total_space_gb": 931.5,
  "utilization_percent": 44.3,
  "categories": {
    "Applications": 120.0,
    "Videos": 80.0,
    "Documents": 12.0,
    "Images": 4.0,
    "Music": 2.0,
    "Downloads": 30.0,
    "System": 150.0,
    "Temporary": 1.5,
    "Other": 13.0
  },
  "files_scanned": 120000,
  "large_files_count": 12,
  "large_files": [
    {"path": "C:\\Videos\\clip.mkv", "size_gb": 4.2, "age_days": 30}
  ],
  "duplicate_groups": 3,
  "duplicate_gb": 0.8,
  "temp_files_count": 40,
  "temp_gb": 1.5,
  "cleanable_gb": 2.3
}
```

`large_files` lists at most the 20 largest files. Category sizes and totals are in
GiB (1024³ bytes).

## Cleanup

Cleanup operates on the latest completed scan. `type` is `temp`, `duplicates`,
`large`, or `smart` (default). `min_size_gb` applies only to `large` and must be a
positive finite number (default `1`). `dry_run` must be a boolean (default `false`).

### Preview a cleanup

```http
POST /api/v1/cleanup/preview
```

Body:

```json
{
  "type": "smart",
  "min_size_gb": 1.0
}
```

Nothing is deleted. The response lists the planned actions, every skip with its
reason, and any adapter failures, and returns a single-use `preview_id`:

```json
{
  "status": "preview",
  "preview_id": "5e2f7c1a-3b4d-4e6f-8a9b-0c1d2e3f4a5b",
  "cleanup_type": "smart",
  "files_deleted": 2,
  "space_freed_bytes": 2097152,
  "intended_actions": ["C:\\Users\\me\\AppData\\Local\\Temp\\a.tmp"],
  "skips": [{"path": "C:\\Users\\me\\Documents\\keep.tmp", "reason": "excluded"}],
  "adapter_failures": []
}
```

Skip reasons include `excluded` (on the exclusion list), `not_in_preview` (added
after the review), `missing`, `candidate_modified`, `candidate_replaced`,
`keeper_missing`, and `keeper_changed`.

Errors: `400` for an invalid `type`, `dry_run`, or `min_size_gb`; `400` when no scan
exists; `409` while a scan is running; `409` when the exclusion list exists but
cannot be read (`Cleanup blocked: ... No files were changed.`).

### Run a cleanup

```http
POST /api/v1/cleanup/run
```

Body:

```json
{
  "type": "smart",
  "dry_run": false,
  "min_size_gb": 1.0,
  "preview_id": "5e2f7c1a-3b4d-4e6f-8a9b-0c1d2e3f4a5b"
}
```

`preview_id` is optional. When supplied, the server only acts on the exact paths
shown in that review and consumes the id (single use). If the scan changed, the
category differs, the review is older than 15 minutes, or the id is unknown or
already used, the request returns `409` with `No files were changed` and nothing is
sent to the Recycle Bin adapter. Candidates added after the review are skipped with
reason `not_in_preview`. Omitting `preview_id` keeps the legacy behaviour for the
CLI and older clients.

Response:

```json
{
  "status": "success",
  "cleanup_type": "smart",
  "space_freed_mb": 2.0,
  "space_freed_bytes": 2097152,
  "files_deleted": 2,
  "errors": [],
  "intended_actions": ["C:\\Users\\me\\AppData\\Local\\Temp\\a.tmp"],
  "skips": [],
  "adapter_failures": [],
  "cleanup_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "timestamp": "2026-12-23T10:05:00.000000"
}
```

`status` is `preview` when `dry_run` is true and `success` otherwise. Files are
moved to the Recycle Bin through `winshell` on Windows; `EATUP_RECYCLE_LOG` replaces
deletion with a recording-only adapter for testing (see README).

Errors: the same `400`/`409` cases as `/api/v1/cleanup/preview`, plus `409` for an
invalid, expired, reused, or mismatched `preview_id`.

## Exclusion list (protected paths)

Protected paths are never sent to the Recycle Bin adapter, in a preview or a real
cleanup. A protected folder covers its descendants. The list is stored at
`data/whitelist.json` (override with `EATUP_WHITELIST_PATH`) and is shared by the
CLI, API, and scheduler.

### List protected paths

```http
GET /api/v1/exclusions
```

Response: `{"status": "ok", "paths": ["c:\\users\\me\\documents\\keep"]}`.

### Protect a path

```http
POST /api/v1/exclusions/add
```

```json
{"path": "C:\\Users\\me\\Documents\\keep"}
```

Response: `{"status": "protected", "path": "...", "paths": [...]}`. Adding the same
path twice is idempotent. `path` must be a non-empty string (`400` otherwise).

### Unprotect a path

```http
POST /api/v1/exclusions/remove
```

```json
{"path": "C:\\Users\\me\\Documents\\keep"}
```

Response: `{"status": "unprotected", "path": "...", "paths": [...]}`. Removing a
path that is not protected is idempotent.

All three endpoints return `409` when the exclusion list exists but is unreadable or
malformed; cleanup is blocked until it is repaired or removed.

## Usage statistics

### Get current disk usage

```http
GET /api/v1/usage/stats
```

Response:

```json
{
  "total_bytes": 1000204886016,
  "used_bytes": 442918502400,
  "free_bytes": 557286383616,
  "percent_used": 44.3,
  "total_gb": 931.5,
  "used_gb": 412.5,
  "free_gb": 519.0
}
```

## Scheduled tasks

Scheduled tasks are stored in `scheduled_tasks.json` next to `scheduler.py` (logs in
`scheduled_tasks_logs.json`). Frequencies are `daily`, `weekly`, and `monthly`;
actions are `scan`, `find_duplicates`, `cleanup_temp`, `cleanup_duplicates`, and
`smart_cleanup`.

### Create a scheduled task

```http
POST /api/v1/schedule/create
```

Body:

```json
{
  "name": "Weekly Deep Clean",
  "drive": "C:",
  "frequency": "weekly",
  "time": "02:00",
  "actions": ["scan", "smart_cleanup"],
  "enabled": true
}
```

`frequency` defaults to `daily`, `time` to `02:00` (24-hour `HH:MM`), `actions` to
`["scan"]`, and `enabled` to `true`. Response:

```json
{
  "status": "created",
  "task_id": "task_20261223_100000_a1b2c3",
  "name": "Weekly Deep Clean"
}
```

Invalid frequency, time, or actions return `400`.

### List scheduled tasks

```http
GET /api/v1/schedule/list
```

Response:

```json
{
  "tasks": [
    {
      "task_id": "task_20261223_100000_a1b2c3",
      "task_name": "Weekly Deep Clean",
      "next_run": "2026-12-30T02:00:00",
      "frequency": "weekly",
      "actions": ["scan", "smart_cleanup"]
    }
  ],
  "recent_logs": []
}
```

### Run a scheduled task now

```http
POST /api/v1/schedule/{task_id}/run
```

The task runs in a background thread; the response is `202`:

```json
{"status": "started", "job_id": "f1e2d3c4-b5a6-4789-8abc-def012345678"}
```

Unknown task ids return `404`; a task that is already running returns `409` with its
`job_id`.

### Get a task run's status

```http
GET /api/v1/schedule/jobs/{job_id}
```

Response:

```json
{
  "job_id": "f1e2d3c4-b5a6-4789-8abc-def012345678",
  "task_id": "task_20261223_100000_a1b2c3",
  "status": "completed",
  "error": null,
  "files_processed": 12,
  "space_freed_mb": 0.0,
  "started_at": 1798000000.0,
  "finished_at": 1798000002.0
}
```

`status` is `running`, `completed`, or `failed`. Unknown job ids return `404`.

## Analytics

Analytics are stored in a local SQLite database (`data/analytics.db`; on Vercel the
database is kept in `/tmp/analytics.db`).

### Usage trends

```http
GET /api/v1/analytics/trends?days=90
```

`days` defaults to `90`. With fewer than two scans (or scans less than a day apart)
the growth fields are `0` and `trend_direction` is `stable`:

```json
{
  "daily_growth_mb": 0,
  "weekly_growth_mb": 0,
  "monthly_growth_mb": 0,
  "trend_direction": "stable",
  "average_utilization": 0,
  "data_points": 0,
  "days_analyzed": 90
}
```

With two or more scans at least a day apart the response also includes
`peak_usage_date`, `lowest_usage_date`, and `prediction_next_30_days_mb`.
`trend_direction` is `increasing` above 100 MB/day, `decreasing` below -100 MB/day,
and `stable` otherwise.

### Recent scans

```http
GET /api/v1/analytics/scans?limit=10
```

Response:

```json
{
  "count": 1,
  "scans": [
    {
      "id": "0b6f0f5e-6f5a-4c1e-9d0e-2f6a1c9b7e11",
      "timestamp": "2026-12-23 10:00:00",
      "drive": "C:",
      "total_used_gb": 412.5,
      "utilization_percent": 44.3,
      "status": "complete"
    }
  ]
}
```

### Cleanup history

```http
GET /api/v1/analytics/cleanup-history?limit=20
```

Response:

```json
{
  "count": 1,
  "cleanups": [
    {
      "id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
      "timestamp": "2026-12-23 10:05:00",
      "type": "smart",
      "files_deleted": 2,
      "space_freed_mb": 2.0,
      "success": true
    }
  ]
}
```

### Overall statistics

```http
GET /api/v1/analytics/statistics
```

Response:

```json
{
  "total_scans": 1,
  "total_cleanups": 1,
  "total_space_freed_mb": 2.0,
  "total_recommendations": 0,
  "recommendation_acceptance_rate": 0,
  "total_space_saved_last_30_days_mb": 2.0
}
```

## Export

### Export the latest scan report

```http
GET /api/v1/export/report
```

Returns the report as a JSON attachment (`Content-Disposition: attachment;
filename=report_YYYYMMDD_HHMMSS.json`), or `404` when no scan is available. The
report includes `scan_date`, `scan_id`, `drive`, totals, categories, counts,
`cleanable_gb`, `cleanup_preview`, `last_cleanup`, and `system_stats` (`cpu_percent`,
`memory_percent`, `disk_percent`, `uptime`, `timestamp`).

## AI suggestions

The suggestion engine is a weighted heuristic in `ai_suggestions.py`; it advises and
never deletes on its own.

### Analyze files or the latest scan

```http
POST /api/v1/ai/analyze
```

Analyze explicit files:

```json
{
  "files": [
    {"path": "C:\\Users\\me\\AppData\\Local\\Temp\\old.tmp", "size": 1024}
  ]
}
```

Response:

```json
{
  "count": 1,
  "skipped": 0,
  "analyses": [
    {
      "filepath": "C:\\Users\\me\\AppData\\Local\\Temp\\old.tmp",
      "size_mb": 0.001,
      "age_days": 30,
      "features": {"age_days": 30, "ext_entropy": 1.0, "path_depth": 7},
      "safety_score": 0.91,
      "recommendation": {
        "confidence": 0.91,
        "priority": "high",
        "action": "delete",
        "reason": "High safety score: Old, rarely accessed, low-risk category",
        "files_involved": [],
        "potential_savings_mb": 0.001,
        "risk_level": "safe"
      }
    }
  ],
  "recommendations": [
    {
      "confidence": 0.91,
      "priority": "high",
      "action": "delete",
      "reason": "High safety score: Old, rarely accessed, low-risk category",
      "files_involved": [],
      "potential_savings_mb": 0.001,
      "risk_level": "safe"
    }
  ]
}
```

Missing or unreadable paths are counted in `skipped` and omitted from `analyses`.
`files` must be a list (`400` otherwise).

Omit `files` to analyze the latest scan's temp files, duplicate groups, and large
files:

```json
{
  "count": 1,
  "recommendations": [
    {
      "confidence": 0.85,
      "priority": "medium",
      "action": "delete",
      "reason": "Duplicate files found (2 copies)",
      "files_involved": ["C:\\Users\\me\\Pictures\\copy.jpg"],
      "potential_savings_mb": 3.2,
      "risk_level": "moderate"
    }
  ]
}
```

Without `files` and without a completed scan the endpoint returns `404`.

### Storage prediction

```http
GET /api/v1/ai/prediction
```

Projects storage growth from the last 90 days of recorded scans. With fewer than two
data points:

```json
{
  "recommendation_count": 0,
  "success_rate": null,
  "data_points": 0,
  "available": false,
  "message": "At least two scans are needed for a storage projection"
}
```

With enough history the response includes `available: true`,
`average_daily_growth_mb`, `trend_direction`, `risk_assessment`, and, when growth is
positive and free space is known, `predicted_full_date`.

## Cloud storage

Cloud storage connections are **not implemented** over the REST API.
`cloud_storage.py` is a CLI demo that needs real OAuth credentials and an interactive
redirect flow. The endpoints exist so clients get an honest `501` instead of a fake
OAuth URL:

```http
POST /api/v1/cloud/connect/google-drive
```

```http
POST /api/v1/cloud/connect/dropbox
```

```http
GET /api/v1/cloud/files
```

```http
GET /api/v1/cloud/stats
```

All four return `501`:

```json
{
  "error": "Not implemented",
  "message": "Cloud storage connections are unavailable over the REST API. cloud_storage.py is a CLI demo only; configure OAuth credentials and an interactive flow before exposing a connect endpoint."
}
```

## Web UI routes

The same server also serves the static UI:

- `GET /` — `index.html`
- `GET /index.html`, `GET /app.html`, `GET /features.html`, `GET /analytics_dashboard.html`
- `GET /static/<path>` — CSS and JavaScript assets
- `GET /favicon.ico`

Other page names return `404`.

## Environment variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `HOST` | `127.0.0.1` | Bind address. Non-loopback hosts require `API_KEY` for destructive endpoints. |
| `PORT` | `5000` | Listen port. |
| `DEBUG` | `false` | Flask debug mode; refused on a non-loopback `HOST`. |
| `API_KEY` | unset | When set, every `/api/v1/*` endpoint except `/api/v1/health` requires `X-API-Key`. |
| `CORS_ORIGINS` | unset | Comma-separated origins allowed to call the API cross-origin. |
| `EATUP_SESSION_PATH` | `data/scan_session.json` | Where the latest scan session is saved. |
| `EATUP_WHITELIST_PATH` | `data/whitelist.json` | Where the exclusion list is saved. |
| `EATUP_RECYCLE_LOG` | unset | Recording-only deletion adapter for tests (JSONL log; files are not touched). |
| `EATUP_RECYCLE_FAIL_CONTAINS` | unset | Makes the recording adapter fail for paths containing this text. |

## Not implemented

The following are **not** part of this API: game-cache endpoints, neural model
training, quantum optimization, blockchain/NFT audit trails, edge/IoT orchestration,
storage forecasting endpoints, user accounts/achievements, rate limiting, webhooks,
WebSocket events, and client SDKs. The `v8.x` modules in the repository are
experimental research code and are not wired to the server.

## Version history

- **1.2.0** — Current API version: real duplicate detection, scan sessions, exclusion
  list, cleanup preview/confirmation tokens, scheduled task jobs, analytics, AI
  suggestions, and honest `501` responses for cloud connections.
