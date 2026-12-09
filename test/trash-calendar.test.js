import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { buildCalendar, escapeText, foldLine } from '../calendar-export.js';

// --- Calendar export: pure RFC 5545 generation -------------------------------------------------

const unfold = text => text.replace(/\r\n[ \t]/g, '');
const sampleWorkspace = () => ({
  subjects: [{ id: 's1', name: 'Bio, Lab; 101' }, { id: 's2', name: 'History' }],
  tasks: [
    { id: 't1', subjectId: 's1', title: 'Write report', status: 'In Progress', priority: 'High', deadline: '2026-12-20', notes: 'Cover a, b; c\nsecond line \\ done' },
    { id: 't2', subjectId: 's2', title: 'Read chapter', status: 'Not Started', priority: 'Low', deadline: '2026-12-31', notes: '' },
    { id: 't3', subjectId: 's1', title: 'Finished work', status: 'Done', priority: 'Low', deadline: '2026-12-01', notes: '' },
    { id: 't4', subjectId: 's1', title: 'No deadline', status: 'Not Started', priority: 'Low', deadline: '', notes: '' },
  ],
  dailyPlans: {
    '2026-12-09': {
      topThreeTaskIds: [],
      timeBlocks: [
        { id: 'b1', taskId: 't2', title: 'Read chapter', subjectId: 's2', startHour: 9.5, durationMinutes: 90 },
        { id: 'b2', taskId: null, title: 'Lunch, break', subjectId: null, startHour: 23, durationMinutes: 60 },
      ],
    },
  },
});

test('calendar text escaping and line folding follow RFC 5545', () => {
  assert.equal(escapeText('a,b;c\\d\ne\r\nf'), 'a\\,b\\;c\\\\d\\ne\\nf');
  const folded = foldLine('DESCRIPTION:' + 'é'.repeat(100));
  for (const line of folded.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
  assert.equal(unfold(folded), 'DESCRIPTION:' + 'é'.repeat(100));
  assert.equal(foldLine('SHORT:line'), 'SHORT:line');
});

test('calendar export builds all-day deadlines and timed blocks with stable UIDs', () => {
  const workspace = sampleWorkspace();
  const plain = buildCalendar(workspace, { now: Date.UTC(2026, 11, 9, 3, 0, 0) });
  assert.ok(plain.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(plain.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/(?<!\r)\n/.test(plain), 'every line ends in CRLF');
  for (const line of plain.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
  const text = unfold(plain);
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 2, 'done and undated tasks are skipped; blocks are opt-in');
  assert.ok(text.includes('UID:task-t1@study-desk.local'));
  assert.ok(text.includes('DTSTART;VALUE=DATE:20261220\r\nDTEND;VALUE=DATE:20261221'));
  assert.ok(text.includes('DTSTAMP:20261209T030000Z'));
  assert.ok(text.includes('SUMMARY:Write report'));
  assert.ok(text.includes('CATEGORIES:Bio\\, Lab\\; 101'));
  assert.ok(text.includes('DESCRIPTION:Subject: Bio\\, Lab\\; 101\\nPriority: High\\nStatus: In Progress\\nDeadline: 2026-12-20\\nNotes: Cover a\\, b\\; c\\nsecond line \\\\ done'));
  assert.ok(!text.includes('Finished work') && !text.includes('No deadline'));

  const withBlocks = unfold(buildCalendar(workspace, { includeTimeBlocks: true, now: Date.UTC(2026, 11, 10) }));
  assert.equal(withBlocks.match(/BEGIN:VEVENT/g).length, 3);
  assert.ok(withBlocks.includes('UID:block-b1@study-desk.local'));
  assert.ok(withBlocks.includes('DTSTART:20261209T093000\r\nDTEND:20261209T110000'));
  assert.ok(withBlocks.includes('SUMMARY:Lunch\\, break'));
  assert.ok(withBlocks.includes('DTSTART:20261209T230000\r\nDTEND:20261210T000000'), 'midnight ends on the next date');
  assert.ok(!withBlocks.includes('UID:task-t2@'), 'a scheduled task is exported through its timed block');
  assert.ok(withBlocks.includes('Priority: Low') && withBlocks.includes('Subject: History'));
  // Re-exporting later keeps identical UIDs so Google/Apple update rather than duplicate.
  const uids = value => [...value.matchAll(/^UID:(.+)$/gm)].map(match => match[1]);
  assert.deepEqual(uids(withBlocks), uids(unfold(buildCalendar(workspace, { includeTimeBlocks: true, now: 1 }))));

  const scoped = unfold(buildCalendar(workspace, { subjectId: 's2', includeTimeBlocks: true }));
  assert.equal(scoped.match(/BEGIN:VEVENT/g).length, 1);
  assert.ok(scoped.includes('X-WR-CALNAME:Study Desk – History'));
});

// --- API: calendar endpoint, Trash, Undo and purge ---------------------------------------------

let directory, server, origin;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'study-desk-trash-'));
  await startServer();
});
async function startServer() {
  server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, STUDY_DESK_DATA_DIR: directory, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [chunk] = await Promise.race([
    once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('Server exited during startup'); }),
  ]);
  origin = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
}
async function stopServer() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
}
after(async () => {
  await stopServer();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function api(method, route, status, body) {
  const multipart = body instanceof FormData;
  const response = await fetch(origin + '/api' + route, {
    method, headers: multipart || body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: multipart ? body : JSON.stringify(body),
  });
  const result = response.status === 204 ? null : await response.json();
  assert.equal(response.status, status, method + ' ' + route + ' ' + JSON.stringify(result));
  if (status >= 400) assert.equal(typeof result.error, 'string');
  const trashId = response.headers.get('x-trash-id');
  return trashId ? Object.assign(result ?? {}, { trashId }) : result;
}
const uploads = () => readdir(path.join(directory, 'uploads'));
const reset = () => api('POST', '/workspace/reset', 200, { confirm: true });
const byId = (a, b) => a.id.localeCompare(b.id);
async function upload(route, fields, name = 'notes.txt', content = 'study notes') {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value != null) form.set(key, value);
  form.set('file', new Blob([content]), name);
  return api('POST', route, 201, form);
}
const calendar = async (query = '') => {
  const response = await fetch(origin + '/api/export/calendar.ics' + query);
  return { response, text: unfold(await response.text()) };
};

test('GET /api/export/calendar.ics serves a downloadable calendar and validates its query', async () => {
  await reset();
  const subject = await api('POST', '/subjects', 201, { name: 'Biology' });
  const other = await api('POST', '/subjects', 201, { name: 'History' });
  const report = await api('POST', '/tasks', 201, { subjectId: subject.id, title: 'Cell report', deadline: '2026-12-20', priority: 'High', notes: 'Bring, the; notes' });
  const reading = await api('POST', '/tasks', 201, { subjectId: other.id, title: 'Reading', deadline: '2026-12-22' });
  await api('POST', '/tasks', 201, { subjectId: subject.id, title: 'Already done', deadline: '2026-12-01', status: 'Done' });
  await api('PUT', '/daily-plans/2026-12-09', 200, { timeBlocks: [
    { taskId: reading.id, title: 'Reading', startHour: 9.5, durationMinutes: 90 },
    { title: 'Custom block', startHour: 14, durationMinutes: 30 },
  ] });

  const full = await calendar('?includeTimeBlocks=true');
  assert.equal(full.response.status, 200);
  assert.equal(full.response.headers.get('content-type'), 'text/calendar; charset=utf-8');
  assert.match(full.response.headers.get('content-disposition'), /attachment; filename="?workspace-schedule\.ics"?/);
  assert.equal(full.text.match(/BEGIN:VEVENT/g).length, 3);
  assert.ok(full.text.includes('DTSTART;VALUE=DATE:20261220'));
  assert.ok(full.text.includes('Notes: Bring\\, the\\; notes'));
  assert.ok(full.text.includes('DTSTART:20261209T093000\r\nDTEND:20261209T110000'));
  assert.ok(full.text.includes('UID:task-' + report.id + '@study-desk.local'));
  assert.ok(!full.text.includes('Already done'));

  const tasksOnly = await calendar();
  assert.equal(tasksOnly.text.match(/BEGIN:VEVENT/g).length, 2);
  assert.ok(tasksOnly.text.includes('DTSTART;VALUE=DATE:20261222'), 'unscheduled export keeps the all-day deadline');

  const scoped = await calendar('?subjectId=' + other.id + '&includeTimeBlocks=true');
  assert.equal(scoped.text.match(/BEGIN:VEVENT/g).length, 1);
  assert.ok(!scoped.text.includes('Cell report'));
  assert.equal((await calendar('?subjectId=missing')).response.status, 404);
  assert.equal((await calendar('?subjectId=bad%20id')).response.status, 400);
  assert.equal((await calendar('?includeTimeBlocks=maybe')).response.status, 400);

  // Soft-deleted tasks disappear from the export until they are restored.
  const removed = await api('DELETE', '/tasks/' + report.id, 204);
  assert.ok(!(await calendar('?includeTimeBlocks=true')).text.includes('Cell report'));
  await api('POST', '/trash/' + removed.trashId + '/restore', 200);
  assert.ok((await calendar('?includeTimeBlocks=true')).text.includes('Cell report'));
});

test('workspace.json gains trash: [] and deleting a subject restores its whole graph in place', async () => {
  await reset();
  const disk = JSON.parse(await readFile(path.join(directory, 'workspace.json'), 'utf8'));
  assert.deepEqual(disk.trash, []);

  const subject = await api('POST', '/subjects', 201, { name: 'Biology' });
  const other = await api('POST', '/subjects', 201, { name: 'History' });
  const cells = await api('POST', '/tasks', 201, { subjectId: subject.id, title: 'Cells', deadline: '2026-12-20' });
  await api('POST', '/tasks', 201, { subjectId: other.id, title: 'Rome', deadline: '2026-12-21' });
  const file = await upload('/resources', { subjectId: subject.id, taskId: cells.id });
  const link = await api('POST', '/resources', 201, { subjectId: subject.id, type: 'link', title: 'Khan', url: 'https://example.com/' });
  await api('POST', '/review-queue', 201, { subjectId: subject.id, title: 'Khan', refType: 'link', refId: link.id });
  const milestone = await api('POST', '/milestones', 201, { title: 'Exam', targetDate: '2026-12-30', subjectId: subject.id });
  await api('PUT', '/daily-plans/2026-12-09', 200, {
    topThreeTaskIds: [cells.id],
    timeBlocks: [{ taskId: cells.id, title: 'Study cells', startHour: 9.5, durationMinutes: 60 }],
  });
  const before = await api('GET', '/workspace', 200);

  const deleted = await api('DELETE', '/subjects/' + subject.id, 204);
  assert.ok(deleted.trashId);
  const trashed = await api('GET', '/workspace', 200);
  assert.deepEqual(trashed.subjects.map(item => item.name), ['History']);
  assert.deepEqual(trashed.tasks.map(item => item.title), ['Rome']);
  assert.deepEqual(trashed.resources, []);
  assert.deepEqual(trashed.reviewQueue, []);
  assert.deepEqual(trashed.dailyPlans['2026-12-09'], { topThreeTaskIds: [], timeBlocks: [] });
  assert.equal(trashed.milestones[0].subjectId, null);
  assert.equal(trashed.trash.length, 1);
  assert.equal(trashed.trash[0].id, deleted.trashId);
  assert.equal(trashed.trash[0].itemType, 'subject');
  assert.equal(trashed.trash[0].name, 'Biology');
  assert.equal(trashed.trash[0].daysRemaining, 30);
  assert.equal(trashed.trash[0].payload, undefined, 'payloads and storage names stay server-side');
  assert.equal((await api('GET', '/trash', 200)).length, 1);
  assert.equal((await uploads()).length, 1, 'the uploaded file stays on disk while trashed');
  await api('GET', '/subjects/' + subject.id, 404);
  assert.equal((await fetch(origin + file.fileUrl)).status, 404);
  const onDisk = JSON.parse(await readFile(path.join(directory, 'workspace.json'), 'utf8'));
  assert.equal(onDisk.trash.length, 1);
  assert.equal(onDisk.trash[0].payload.subject.id, subject.id);
  assert.ok(!(await calendar('?includeTimeBlocks=true')).text.includes('Cells'));

  const restored = await api('POST', '/trash/' + deleted.trashId + '/restore', 200);
  assert.equal(restored.itemType, 'subject');
  const after = await api('GET', '/workspace', 200);
  assert.deepEqual(after.trash, []);
  assert.deepEqual(after.subjects, before.subjects);
  assert.deepEqual(after.tasks.toSorted(byId), before.tasks.toSorted(byId));
  assert.deepEqual(after.resources.toSorted(byId), before.resources.toSorted(byId));
  assert.deepEqual(after.reviewQueue, before.reviewQueue);
  assert.deepEqual(after.milestones, before.milestones);
  assert.equal(after.milestones[0].id, milestone.id);
  assert.deepEqual(after.dailyPlans, before.dailyPlans);
  assert.equal(await (await fetch(origin + file.fileUrl)).text(), 'study notes');
  assert.equal((await uploads()).length, 1);
  await api('POST', '/trash/' + deleted.trashId + '/restore', 404);
});

test('tasks, links, files and Inbox entries restore to their original position', async () => {
  await reset();
  const subject = await api('POST', '/subjects', 201, { name: 'Physics' });
  const create = title => api('POST', '/tasks', 201, { subjectId: subject.id, title });
  const a = await create('A');
  const b = await create('B');
  await create('C');
  const titles = async () => (await api('GET', '/tasks', 200)).map(task => task.title);
  const task = await api('DELETE', '/tasks/' + b.id, 204);
  assert.deepEqual(await titles(), ['A', 'C']);
  assert.equal((await api('GET', '/workspace', 200)).trash[0].parentName, 'Physics');
  await api('POST', '/trash/' + task.trashId + '/restore', 200);
  assert.deepEqual(await titles(), ['A', 'B', 'C']);

  const first = await api('POST', '/resources', 201, { subjectId: subject.id, type: 'link', title: 'First', url: 'https://example.com/1' });
  await api('POST', '/resources', 201, { subjectId: subject.id, type: 'link', title: 'Second', url: 'https://example.com/2' });
  const link = await api('DELETE', '/resources/' + first.id, 204);
  assert.deepEqual((await api('GET', '/resources', 200)).map(item => item.title), ['Second']);
  assert.equal((await api('GET', '/workspace', 200)).trash[0].itemType, 'link');
  await api('POST', '/trash/' + link.trashId + '/restore', 200);
  assert.deepEqual((await api('GET', '/resources', 200)).map(item => item.title), ['First', 'Second']);

  const material = await upload('/resources', { subjectId: subject.id, taskId: a.id }, 'sheet.txt', 'worksheet');
  const file = await api('DELETE', '/resources/' + material.id, 204);
  const entry = (await api('GET', '/workspace', 200)).trash.find(item => item.id === file.trashId);
  assert.equal(entry.itemType, 'file');
  assert.equal(entry.name, 'sheet.txt');
  assert.equal((await uploads()).length, 1);
  await api('POST', '/trash/' + file.trashId + '/restore', 200);
  const restoredFile = (await api('GET', '/resources?taskId=' + a.id, 200))[0];
  assert.equal(await (await fetch(origin + restoredFile.fileUrl)).text(), 'worksheet');

  const note = await api('POST', '/inbox', 201, { content: 'Remember the lab goggles' });
  await api('POST', '/inbox', 201, { content: 'Second thought' });
  const inboxFile = await upload('/inbox', {}, 'scan.txt', 'scanned');
  const trashedNote = await api('DELETE', '/inbox/' + note.id, 204);
  const trashedScan = await api('DELETE', '/inbox/' + inboxFile.id, 204);
  assert.deepEqual((await api('GET', '/inbox', 200)).map(item => item.content), ['Second thought']);
  assert.equal((await uploads()).length, 2);
  await api('POST', '/trash/' + trashedScan.trashId + '/restore', 200);
  await api('POST', '/trash/' + trashedNote.trashId + '/restore', 200);
  const inbox = await api('GET', '/inbox', 200);
  assert.deepEqual(inbox.map(item => item.content), ['Remember the lab goggles', 'Second thought', 'scan.txt']);
  assert.equal(await (await fetch(origin + inbox[2].fileUrl)).text(), 'scanned');
});

test('restoring a task whose subject is gone asks for a subject, or follows its trashed subject', async () => {
  await reset();
  const home = await api('POST', '/subjects', 201, { name: 'Original' });
  const task = await api('POST', '/tasks', 201, { subjectId: home.id, title: 'Essay', deadline: '2026-12-20' });
  await upload('/resources', { subjectId: home.id, taskId: task.id }, 'draft.txt', 'draft');
  const trashedTask = await api('DELETE', '/tasks/' + task.id, 204);
  const trashedSubject = await api('DELETE', '/subjects/' + home.id, 204);

  const entry = (await api('GET', '/trash', 200)).find(item => item.id === trashedTask.trashId);
  assert.equal(entry.parentName, 'Original');
  assert.equal(entry.parentTrashId, trashedSubject.trashId);
  const blocked = await api('POST', '/trash/' + trashedTask.trashId + '/restore', 409);
  assert.equal(blocked.code, 'parent-missing');
  assert.equal((await api('GET', '/tasks', 200)).length, 0, 'a failed restore changes nothing');
  assert.equal((await api('GET', '/trash', 200)).length, 2);
  await api('POST', '/trash/' + trashedTask.trashId + '/restore', 400, { subjectId: 'bad id' });
  await api('POST', '/trash/' + trashedTask.trashId + '/restore', 404, { subjectId: 'missing' });
  await api('POST', '/trash/' + trashedTask.trashId + '/restore', 404, { subjectId: home.id });

  const adopted = await api('POST', '/subjects', 201, { name: 'Adopted' });
  const restored = await api('POST', '/trash/' + trashedTask.trashId + '/restore', 200, { subjectId: adopted.id });
  assert.equal(restored.record.subjectId, adopted.id);
  const [attachment] = await api('GET', '/resources?taskId=' + task.id, 200);
  assert.equal(attachment.subjectId, adopted.id);
  assert.equal(await (await fetch(origin + attachment.fileUrl)).text(), 'draft');

  // The old subject can still be restored separately, and then its tasks restore in place.
  await api('POST', '/trash/' + trashedSubject.trashId + '/restore', 200);
  const second = await api('POST', '/tasks', 201, { subjectId: home.id, title: 'Second' });
  const again = await api('DELETE', '/tasks/' + second.id, 204);
  assert.equal((await api('POST', '/trash/' + again.trashId + '/restore', 200)).record.subjectId, home.id);
});

test('permanent delete and Empty Trash remove entries and leave no orphaned uploads', async () => {
  await reset();
  const subject = await api('POST', '/subjects', 201, { name: 'Chemistry' });
  const material = await upload('/resources', { subjectId: subject.id }, 'lab.txt', 'lab');
  const scan = await upload('/inbox', {}, 'scan.txt', 'scan');
  const cover = new FormData();
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');
  cover.set('file', new Blob([png], { type: 'image/png' }), 'cover.png');
  await api('POST', '/subjects/' + subject.id + '/cover', 200, cover);
  assert.equal((await uploads()).length, 3);

  const resource = await api('DELETE', '/resources/' + material.id, 204);
  const inbox = await api('DELETE', '/inbox/' + scan.id, 204);
  assert.equal((await uploads()).length, 3, 'trashing never removes bytes');
  await api('DELETE', '/trash/' + resource.trashId, 204);
  assert.equal((await uploads()).length, 2);
  await api('DELETE', '/trash/' + resource.trashId, 404);
  await api('DELETE', '/trash/bad%20id', 400);

  const trashedSubject = await api('DELETE', '/subjects/' + subject.id, 204);
  assert.equal((await uploads()).length, 2, 'the cover image survives inside the trashed subject');
  assert.equal((await api('GET', '/workspace', 200)).trash.length, 2);
  await api('DELETE', '/trash', 204);
  assert.deepEqual(await uploads(), []);
  assert.deepEqual((await api('GET', '/workspace', 200)).trash, []);
  await api('POST', '/trash/' + inbox.trashId + '/restore', 404);
  await api('POST', '/trash/' + trashedSubject.trashId + '/restore', 404);
});

test('trash survives portable exports and snapshots, including uploaded bytes', async () => {
  await reset();
  const subject = await api('POST', '/subjects', 201, { name: 'Archive' });
  const task = await api('POST', '/tasks', 201, { subjectId: subject.id, title: 'Scan pages', deadline: '2026-12-20' });
  await upload('/resources', { subjectId: subject.id, taskId: task.id }, 'pages.txt', 'pages');
  const scan = await upload('/inbox', {}, 'inbox.txt', 'inbox bytes');
  const deletedSubject = await api('DELETE', '/subjects/' + subject.id, 204);
  const deletedScan = await api('DELETE', '/inbox/' + scan.id, 204);
  const snapshot = await api('POST', '/backups/now', 201);

  const backup = await api('GET', '/export', 200);
  assert.equal(backup.trash.length, 2);
  const subjectEntry = backup.trash.find(item => item.itemType === 'subject');
  assert.equal(subjectEntry.payload.resources[0].storageName, undefined);
  assert.equal(Buffer.from(subjectEntry.payload.resources[0].fileData, 'base64').toString(), 'pages');

  await api('DELETE', '/trash', 204);
  assert.deepEqual(await uploads(), []);
  const imported = await api('POST', '/import', 200, backup);
  assert.equal(imported.trash.length, 2);
  assert.equal((await uploads()).length, 2);
  const restoredSubject = imported.trash.find(item => item.itemType === 'subject');
  await api('POST', '/trash/' + restoredSubject.id + '/restore', 200);
  const [resource] = await api('GET', '/resources', 200);
  assert.equal(await (await fetch(origin + resource.fileUrl)).text(), 'pages');
  const restoredScan = (await api('GET', '/workspace', 200)).trash.find(item => item.itemType === 'inbox');
  await api('POST', '/trash/' + restoredScan.id + '/restore', 200);
  assert.equal(await (await fetch(origin + (await api('GET', '/inbox', 200))[0].fileUrl)).text(), 'inbox bytes');

  const invalid = structuredClone(backup);
  invalid.trash[0].itemType = 'folder';
  await api('POST', '/import', 400, invalid);

  await api('DELETE', '/trash', 204);
  await reset();
  assert.deepEqual(await uploads(), []);
  const fromSnapshot = await api('POST', '/backups/' + snapshot.filename + '/restore', 200);
  assert.equal(fromSnapshot.trash.length, 2);
  assert.equal((await uploads()).length, 2);
  await api('DELETE', '/trash/' + fromSnapshot.trash.find(item => item.itemType === 'subject').id, 204);
  await api('DELETE', '/trash/' + fromSnapshot.trash.find(item => item.itemType === 'inbox').id, 204);
  assert.deepEqual(await uploads(), []);
  assert.ok(deletedSubject.trashId && deletedScan.trashId);
});

test('legacy files migrate to trash: [] and entries older than 30 days are purged on startup', async () => {
  await reset();
  const subject = await api('POST', '/subjects', 201, { name: 'Purge' });
  const stale = await upload('/resources', { subjectId: subject.id }, 'stale.txt', 'stale');
  const fresh = await upload('/inbox', {}, 'fresh.txt', 'fresh');
  const staleTrash = await api('DELETE', '/resources/' + stale.id, 204);
  const freshTrash = await api('DELETE', '/inbox/' + fresh.id, 204);
  assert.equal((await uploads()).length, 2);

  const file = path.join(directory, 'workspace.json');
  const edited = JSON.parse(await readFile(file, 'utf8'));
  const daysAgo = days => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  edited.trash.find(item => item.id === staleTrash.trashId).deletedAt = daysAgo(31);
  edited.trash.find(item => item.id === freshTrash.trashId).deletedAt = daysAgo(29);
  await stopServer();
  await writeFile(file, JSON.stringify(edited));
  await startServer();

  const purged = await api('GET', '/workspace', 200);
  assert.deepEqual(purged.trash.map(item => item.id), [freshTrash.trashId]);
  assert.equal(purged.trash[0].daysRemaining, 1);
  const names = await uploads();
  assert.equal(names.length, 1, 'only the purged entry file is deleted');
  const disk = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(disk.trash.map(item => item.id), [freshTrash.trashId]);
  assert.equal(disk.trash[0].payload.item.fileMeta.storageName, names[0]);

  // A workspace written before trash existed gets an empty list and keeps working.
  await api('DELETE', '/trash', 204);
  const legacy = JSON.parse(await readFile(file, 'utf8'));
  delete legacy.trash;
  await stopServer();
  await writeFile(file, JSON.stringify(legacy));
  await startServer();
  assert.deepEqual((await api('GET', '/workspace', 200)).trash, []);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).trash, []);
  assert.deepEqual(await uploads(), []);
});
