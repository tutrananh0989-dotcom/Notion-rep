# Study Desk

Study Desk is a local workspace for subjects, notes, tasks, study materials, and study sessions. The dashboard shows task progress and upcoming deadlines.

## Getting around

Press **Ctrl+K** on Windows or Linux, **Cmd+K** on Mac, or select the search button in the top bar. Type part of a view, subject, task, or material name. Use the arrow keys and **Enter** to choose a result, or **Esc** to return to your work. A material result takes you to its link in the subject's Materials tab.

Choose **Start a quick Focus session** for a 25-minute Pomodoro. From a task, the timer uses that task and subject. From a subject, it uses that subject. Elsewhere, the command shows the first subject in your workspace. If a timer is already running or paused, the command returns to it. In an empty workspace it opens the subject form.

In **Settings → Workspace data**, choose **Load Sample Workspace** for three subjects with notes, dated tasks, readings, and study sessions on each of the past 30 days including today. **Reset Workspace** starts with empty subjects, tasks, materials, and study history, plus the default preferences, playlist, and quotes. Both actions ask for confirmation and replace uploaded files and the current timer. Export first to keep a copy.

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

**Portable backup.** In Settings, choose **Export JSON** and keep the downloaded file outside the project. To restore it, choose **Import JSON**, select the backup, and confirm **Restore workspace**. The backup includes subjects, tasks, materials and their file bytes, roadmap order, saved settings, and completed study sessions. A running or paused timer lives in the browser tab. Finish a session before backing up if you want it in your history.

**Folder backup.** Stop the server with Ctrl+C and copy the entire `data/` folder to a dated backup folder. Keep `workspace.json` and `uploads/` together. To restore, stop the server, move the current data folder aside, copy the backed-up folder into its place, and run `npm start`. Open a subject and one of its uploaded materials to check the restore. If you set `STUDY_DESK_DATA_DIR`, use that directory in place of `data/`. Use a folder backup when uploads exceed the 96 MB combined JSON backup limit. Each upload supports up to 25 MB.

## API

`/api/workspace` returns the current workspace. `/api/subjects`, `/api/tasks`, and `/api/resources` support list and create with `GET` and `POST`. Their `/:id` routes support `GET`, `PATCH`, `PUT`, and `DELETE`. Send a JSON body for links or multipart form data with a `file` field for uploads. Retrieve an uploaded file at `/api/resources/:id/file` and add `?download=1` to force download.

`PATCH /api/roadmap/order` takes a JSON object with a `roadmapOrder` array of two or more task IDs. It reorders the supplied IDs within their existing slots and returns the full saved order.

`PATCH /api/focus` updates loop, volume, or mute settings. Use `POST /api/focus/playlist` and `POST /api/focus/quotes` to add entries, then `PATCH` or `DELETE` on their `/:id` routes. Use `PATCH /api/focus/playlist/:id/move` with an `offset` of 1 or -1 to reorder. `POST /api/study-sessions` logs a session. Retrying an identical session with the same ID returns the saved record. Workspace backups include these records.

Use `/api/settings` to read, update, or reset preferences. Use `GET /api/export` to download a backup and `POST /api/import` with a JSON body to restore one.

`POST /api/workspace/sample` and `POST /api/workspace/reset` replace the workspace and require `{"confirm":true}`. Both return the new workspace. Invalid input returns a JSON error with a 4xx status. An unknown item ID returns 404.
