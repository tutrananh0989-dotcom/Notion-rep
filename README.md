# Study Desk

Study Desk is a local workspace for subjects, notes, tasks, study materials, and study sessions. The dashboard shows task progress and upcoming deadlines.

## Getting around

Press **Ctrl+K** on Windows or Linux, **Cmd+K** on Mac, or select the search button in the top bar. Type part of a view, subject, task, or material name. Use the arrow keys and **Enter** to choose a result, or **Esc** to return to your work. A material result takes you to its link in the subject's Materials tab.

Choose **Start a quick Focus session** for a 25-minute Pomodoro. From a task, the timer uses that task and subject. From a subject, it uses that subject. Elsewhere, the command shows the first subject in your workspace. If a timer is already running or paused, the command returns to it. In an empty workspace it opens the subject form.

In **Settings → Workspace data**, choose **Load Sample Workspace** for three subjects with notes, dated tasks, an example Inbox, tagged readings and a Markdown worksheet, and study sessions on each of the past 30 days including today. **Reset Workspace** clears subjects, tasks, materials, the Inbox, and study history, then restores default preferences, playlist, and quotes. Both actions ask for confirmation and replace uploaded files and the current timer. Export first to keep a copy.

## Inbox, previews, and tags

Use **Quick Inbox** on the Dashboard or open **Inbox** from the sidebar. Type a thought, paste a standalone web URL, or drop a file on the capture bar. **Move to Subject** can turn text or links into a task, saved link, or appended subject note. An uploaded file can become a subject material or an attachment on a new task.

Choose **Preview** on a file to open it alongside the subject's notes. Use the width button to switch between 50/50 and 65/35, and use the zoom controls on images. PDFs use the browser's built-in viewer. Text and Markdown previews support files up to 1 MB. Other formats show the filename, size, and a download link. Subject notes save while you type and show **Saved** when the write completes.

Add or remove tags from task and material rows that show an **Add tag** field. Type an existing tag to see suggestions. The **Tags** view lists counts and groups matching tasks, links, and files across subjects. Click a material's reading badge to cycle through **To Read**, **In Progress**, and **Reviewed**. The subject's **Materials** tab shows a reading status filter and the total reviewed count.

## Knowledge Studio

Open a subject’s **Notes** tab. **Write** edits the original Markdown and **Preview** renders it, including GFM tables and checklists, highlighted code, callouts, collapsible details, and KaTeX math. Use **Save notes** to commit your edits. Type `/` at the beginning of a line or after a space to insert a template. Use the arrow keys and Enter, or click a menu item.

Type `[[` to find a subject, task, or material. Preview links open the matching item. When titles collide, autocomplete inserts a type and ID to preserve the selected destination. **Backlinks** lists incoming references. In **Knowledge Graph**, solid lines show note references and dashed lines show shared task or material tags. Click a node to highlight its neighbors, then double-click or choose **Open subject** to navigate.

Write a `<details><summary>Question</summary>Answer</details>` block, or put `Q: Question` and `A: Answer` on consecutive lines. **Quick Recall** saves the current draft and opens the cards. Click or press Space to flip. Press **1** for Again or **2** for Good. Missed cards return at the end of the queue. Grades are saved per subject and per question/answer pair. Existing plain-text notes work without migration.

## Roadmap

See active tasks across all subjects or filter to one subject. Auto-sequenced mode sorts by start date, deadline, and priority. When comparing either date, tasks missing that date sort after tasks that have it. In Manual mode, drag the grip or use the move buttons to save a custom order. That order is included in workspace backups.

Use Timeline for numbered steps or Gantt for weekly and monthly date bars. A task with only one date appears on that day. Use **New task** to add a task, or select an existing task to edit its notes and attachments in the drawer.

## Focus Studio and analytics

Choose a study method and subject, optionally select a task, and start the timer. A finished focus phase logs its full duration and prepares the next phase. Start that phase when you're ready. The stopwatch logs whole minutes when you finish a session of at least one minute. The running timer survives backgrounding, navigation within Study Desk, and reloads in the same browser tab.

Enter Zen Mode to hide the sidebar and request browser fullscreen. The playlist, video settings, and personal quotes are saved in the workspace. YouTube playback requires an internet connection and an embeddable video.

Play a video to start the playlist. When it ends, the player advances in the saved order and stops after the last video. Enable **Loop playlist** to return to the first video. If the browser pauses autoplay, press Play in the video player.

Analytics shows all-time totals and streaks. The selected range controls the daily heatmap, subject chart, and recent session list. A streak stays current if you studied today or yesterday. Select a day to see its sessions or use **Log manual session** to record offline study. Sessions are filed by the local date they completed, or by the date you pick for a manual entry.

## Run locally

Install Node.js 22 or newer. Run the following commands from this directory.

    npm ci
    npm start

Open http://127.0.0.1:3000. Use Ctrl+C to stop the server. Run `npm run check` for JavaScript syntax checks and `npm test` for regression tests. The API tests start their own server with a temporary data directory.

## Data and backups

The first launch creates `data/workspace.json` with sample subjects and tasks. Uploads go to `data/uploads/`. The server listens on the loopback interface. The interface also works offline with its local styles and icon fallback.

**Portable backup.** In Settings, choose **Export JSON** and keep the downloaded file outside the project. To restore it, choose **Import JSON**, select the backup, and confirm **Restore workspace**. The backup includes the Inbox, subjects, tasks, materials and uploaded files, tags, reading statuses, roadmap order, saved settings, and completed study sessions. A running or paused timer lives in the browser tab. Finish a session before backing up if you want it in your history.

**Local snapshots.** Open **Settings → Backups & Data Safety** to create, download, or restore a snapshot. Startup and the first workspace write on a new local day save the current JSON in `data/backups/`. The default retention is seven daily snapshots. Changing **Daily backups to keep** applies immediately. Manual and pre-restore snapshots stay until you remove them. Restore asks for confirmation and saves the current workspace before replacing it.

Each snapshot JSON contains workspace records and file references. Its adjacent `.json.files/` directory holds the referenced uploads, so a local restore can recover deleted attachments. Keep these together when copying snapshots. **Download** saves the JSON alone. **Export JSON** bundles the current workspace and attachments into one portable file.

**Subject Markdown.** Choose **Export .md** in a subject header for its saved notes, task checklist in roadmap order, materials index, and logged study time. The file index includes original filenames, reading status, and tags.

**Folder backup.** Stop the server with Ctrl+C and copy the entire `data/` folder to a dated backup folder. Keep `workspace.json` and `uploads/` together. To restore, stop the server, move the current data folder aside, copy the backed-up folder into its place, and run `npm start`. Open a subject and one of its uploaded materials to check the restore. If you set `STUDY_DESK_DATA_DIR`, use that directory in place of `data/`. Use a folder backup when uploads exceed the 96 MB combined JSON backup limit. Each upload supports up to 25 MB.

## API

`/api/workspace` returns the current workspace. `/api/subjects`, `/api/tasks`, and `/api/resources` support list and create with `GET` and `POST`. Their `/:id` routes support `GET`, `PATCH`, `PUT`, and `DELETE`. Send a JSON body for links or multipart form data with a `file` field for uploads. Retrieve an uploaded file at `/api/resources/:id/file` and add `?download=1` to force download.

`GET /api/inbox` lists captures. `POST /api/inbox` accepts JSON with `content` and an optional link `url`, or multipart form data with a `file` field. Use `GET` or `DELETE /api/inbox/:id` for an entry and `GET /api/inbox/:id/file` for its upload. `POST /api/inbox/:id/move` takes a `subjectId` and destination `type` (`task`, `link`, `note`, or `file`). Include `title` for tasks, links, and subject files, `url` for saved links when the capture lacks a URL, and optional `deadline` and `priority` for tasks.

Use `PATCH /api/tasks/:id` and `PATCH /api/resources/:id` to replace an item's `tags` array. Use `PUT` or `DELETE` on either item's `/tags/:tag` subroute to add or remove a single tag. Resources also accept `readingStatus`. Use `PATCH /api/subjects/:id` with `notes` to save the split pane's editor. Add `?preview=1` to a file URL to request a supported inline format.

`PATCH /api/roadmap/order` takes a JSON object with a `roadmapOrder` array of two or more task IDs. It reorders the supplied IDs within their existing slots and returns the full saved order.

`PATCH /api/focus` updates loop, volume, or mute settings. Use `POST /api/focus/playlist` and `POST /api/focus/quotes` to add entries, then `PATCH` or `DELETE` on their `/:id` routes. Use `PATCH /api/focus/playlist/:id/move` with an `offset` of 1 or -1 to reorder. `POST /api/study-sessions` logs a session. Retrying an identical session with the same ID returns the saved record. Workspace backups include these records.

Use `/api/settings` to read, update, or reset preferences. Use `GET /api/export` to download a backup and `POST /api/import` with a JSON body to restore one.

`PUT /api/subjects/:id/flashcards/:cardId/review` records `result` (`again` or `good`), an ISO `reviewedAt` timestamp, and the current `workspaceId`. The card ID is the SHA-256 hex digest of the UTF-8 JSON array containing its trimmed question and answer. Replaying the same grade and timestamp is idempotent. The response contains `lastResult`, `streak`, and `reviewedAt`.

`GET /api/backups` lists snapshot filenames, creation timestamps, and JSON sizes in bytes. `POST /api/backups/now` saves a manual snapshot and returns its metadata. Use `GET /api/backups/:filename/download` to download the JSON or `POST /api/backups/:filename/restore` to restore it and receive the restored workspace. Set `backupRetentionDays` to a positive integer with `PATCH /api/settings`. Use `GET /api/subjects/:id/export-md` to download a subject as Markdown.

`POST /api/workspace/sample` and `POST /api/workspace/reset` replace the workspace and require `{"confirm":true}`. Both return the new workspace. Invalid input returns a JSON error with a 4xx status. An unknown item ID returns 404.
