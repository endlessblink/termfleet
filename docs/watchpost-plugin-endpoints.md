# Watchpost API for the TermFleet Watchpost plugin

For the AI factory project. TermFleet reaches Watchpost only through `WATCHPOST_URL` (today the local PC, port 6010; later the VPS). Nothing below may assume a host.

The plugin is off by default and the public TermFleet build must work without Watchpost.

## Already served (the plugin reuses these, no change needed)

| Use | Method + path | Payload / notes |
|---|---|---|
| Connection check | `GET /api/health/quick` | Any 2xx = connected |
| Project list | `GET /api/projects` | Project chips on the Tasks screen |
| Change task status | `POST /api/task/:id/status?project=<name>` | `{ "status": "...", "why": "..." }` |
| Factory floor (screen) | `GET /factory/floor` + `GET /api/factory/floor` | TermFleet already embeds this in its Factory view; the plugin points to that view, no second copy |
| Factory questions | `GET /api/factory/board`, `POST /api/factory/questions/:id` | `{ "answer": "yes" \| "no" \| "later" \| "seen" \| "pick:N" }` |

CORS is already open (`app.use(cors())`).

## New endpoints needed

1. **What's new today** `GET /api/today?since=<ISO time>`
   ```json
   { "audit": { "at": "ISO", "summary": "one plain Hebrew line",
              "closed": 14, "stuck": 2, "created": 5, "problems": 1 },
     "items": [ { "id": "...", "project": "...", "kind": "task_done|task_new|failure|waiting|note",
                  "title": "plain Hebrew", "at": "ISO", "task_id": "R1-3" } ] }
   ```
   `audit` is the latest nightly audit result, or `null` when none ran. Items newest first, max 50.

2. **Decisions waiting for Noam, one list** `GET /api/decisions?state=pending`
   ```json
   { "decisions": [ { "id": "src:123", "source": "factory_question|approval|inbox",
       "project": "...", "task_id": "...", "title": "...", "body": "...",
       "options": [ { "value": "approve", "label": "אישור" }, { "value": "reject", "label": "דחייה" } ],
       "created_at": "ISO" } ], "pending": 3 }
   ```
   Wraps factory questions, approvals and inbox questions so the plugin reads one list. Not TermFleet's own `/api/factory/decisions` cards: TermFleet already holds those and the plugin merges them itself.

3. **Answer a decision** `POST /api/decisions/:id/answer`
   `{ "value": "approve" | "reject" | "pick:N" | "later" | "comment", "text": "reply text, required with comment" }` -> `{ "ok": true, "state": "answered" }`.
   Idempotent: a second answer returns `409` with the recorded answer.

4. **Comment on a task** `POST /api/task/:id/comment?project=<name>`
   `{ "text": "...", "by": "noam" }` -> `{ "ok": true, "comment": { "id", "text", "by", "at" } }`.
   Also `GET /api/task/:id/comments?project=<name>`. (Today only priority and status can be written.)

5. **Tasks of one project, as JSON** `GET /api/project-tasks?project=<name>`
   `{ "tasks": [ { "id": "R1-3", "title": "...", "status": "in_progress", "priority": "P1", "updated_at": "ISO" } ] }`
   Open tasks first. (`/api/master-plan` and `/api/project-plan` return only the markdown text.)

6. **Status list** `GET /api/task-statuses`
   `{ "statuses": [ { "value": "planned", "label": "מתוכנן", "open": true }, ... ] }`
   So the plugin never breaks on a new status (as `superseded` broke the screen on 8 Dec).

## Auth for writes (everywhere, localhost included)

Every write made in Noam's name (3, 4, the status change, the question answer) must carry `Authorization: Bearer <key>` with the `termfleet` key, from every caller, localhost included. A write without it is refused (401). Known gap (10 Dec 2026): Watchpost checks the key on the decision answer and the task comment, but the status change (`POST /api/task/:id/status`) does not check it yet; that fix belongs to the AI factory project. TermFleet already sends the key on every write. Keys are made with the existing `watchpost-factory key add NAME`. TermFleet reads it only from its own file `~/.config/termfleet/watchpost-key`, and only when that file is `chmod 600`. It is never read from the shared `agent.env`, and it is passed to curl through stdin, never on the command line. Reads stay open on localhost/Tailscale. The plugin reads the key file on every call, so a new or changed key takes effect without a restart.

## How TermFleet calls these

The desktop app calls Watchpost from its backend (system `curl`), only `GET`/`POST` under `/api/`, 8 s timeout. Address order: the plugin's own setting, then `WATCHPOST_URL` from the environment, then `WATCHPOST_URL` in `~/.config/watchpost/agent.env`. With no address set, the plugin calls nothing and shows "not set up". When an endpoint returns 404, its screen shows "waiting for a Watchpost update", so the plugin can ship before these endpoints exist.

## Not in scope here

"Only Noam closes a task" enforcement stays in the AI factory project.
