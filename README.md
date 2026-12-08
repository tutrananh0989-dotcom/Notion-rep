# Study Desk

Study Desk is a local workspace for subjects, notes, tasks, and study materials. The dashboard shows task progress and upcoming deadlines. Focus Studio and Analytics & Heatmap are placeholders for later phases.

## Roadmap

See active tasks across all subjects or filter to one subject. Auto-sequenced mode sorts by start date, deadline, and priority. When comparing either date, tasks missing that date sort after tasks that have it. In Manual mode, drag the grip or use the move buttons to save a custom order. That order is included in workspace backups.

Use Timeline for numbered steps or Gantt for weekly and monthly date bars. A task with only one date appears on that day. Use **New task** to add a task, or select an existing task to edit its notes and attachments in the drawer.

## Run locally

Install Node.js 22 or newer. Run the following commands from this directory.

    npm ci
    npm start

Open http://127.0.0.1:3000. Use Ctrl+C to stop the server. Run `npm run check` to check the JavaScript syntax.

## Data and backups

The first launch creates `data/workspace.json` with sample subjects and tasks. Uploads go to `data/uploads/`. The server listens on the loopback interface. The interface also works offline with its local styles and icon fallback.

In **Settings**, choose **Export JSON** to download a backup that includes uploaded files. **Import JSON** replaces your current workspace with the backup. Uploads are limited to 25 MB per file. For a workspace with more than 96 MB of uploaded materials, stop the app and copy the entire `data/` folder. Restore that copy while the app is stopped.

## API

`/api/workspace` returns the current workspace. `/api/subjects`, `/api/tasks`, and `/api/resources` support list and create with `GET` and `POST`. Their `/:id` routes support `GET`, `PATCH`, `PUT`, and `DELETE`. Send a JSON body for links or multipart form data with a `file` field for uploads. Retrieve an uploaded file at `/api/resources/:id/file` and add `?download=1` to force download.

`PATCH /api/roadmap/order` takes a JSON object with a `roadmapOrder` array of two or more task IDs. It reorders the supplied IDs within their existing slots and returns the full saved order.

Use `/api/settings` to read, update, or reset preferences. Use `GET /api/export` to download a backup and `POST /api/import` with a JSON body to restore one.
