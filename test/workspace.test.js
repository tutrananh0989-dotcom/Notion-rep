import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { studyDate } from '../public/js/study.js';

let directory, server, origin;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'study-desk-test-'));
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
  return result;
}

test('daily backups rotate on startup and writes, while manual and safety snapshots restore deleted attachments', async () => {
  const dir = path.join(directory, 'backups');
  const daily = 'workspace-' + studyDate() + '.json';
  const disk = () => readFile(path.join(directory, 'workspace.json'), 'utf8');
  const download = name => fetch(origin + '/api/backups/' + name + '/download');
  const restore = (name, status = 200) => api('POST', '/backups/' + name + '/restore', status);
  assert.equal(await (await download(daily)).text(), await disk());
  const sample = await api('POST', '/workspace/sample', 200, { confirm: true });
  const sampled = await disk();
  const [first, second] = await Promise.all([api('POST', '/backups/now', 201), api('POST', '/backups/now', 201)]);
  assert.notEqual(first.filename, second.filename);
  const response = await download(first.filename);
  assert.match(response.headers.get('content-disposition'), /attachment/);
  assert.equal(await response.text(), sampled);
  assert.equal(first.size, Buffer.byteLength(sampled));
  assert.ok(Number.isFinite(Date.parse(first.createdAt)));

  // Simulate a new day's first write by removing today's managed snapshot.
  await rm(path.join(dir, daily));
  await api('POST', '/workspace/reset', 200, { confirm: true });
  const reset = await disk();
  assert.equal(await (await download(daily)).text(), sampled);
  assert.deepEqual(await readdir(path.join(directory, 'uploads')), []);
  const restored = await restore(first.filename);
  assert.deepEqual(restored.resources, sample.resources);
  assert.deepEqual(restored.studySessions, sample.studySessions);
  const worksheet = restored.resources.find(r => r.type === 'file');
  assert.match(await (await fetch(origin + worksheet.fileUrl)).text(), /Graph traversal practice/);
  const safety = (await api('GET', '/backups', 200)).find(b => b.filename.startsWith('pre-restore-'));
  assert.equal(await (await download(safety.filename)).text(), reset);
  assert.deepEqual((await restore(safety.filename)).subjects, []);

  const before = await disk();
  const invalid = 'workspace-2000-01-01-130000.json';
  for (const contents of ['broken JSON', '{"version":1,"subjects":false}']) {
    await writeFile(path.join(dir, invalid), contents);
    await restore(invalid, 400);
    assert.equal(await disk(), before);
  }
  for (const filename of ['..%2Fworkspace.json', '..%5Cworkspace.json', '%252e%252e%252fworkspace.json',
    'workspace.json', first.filename + '%00', first.filename + '%3Astream']) {
    await api('GET', '/backups/' + filename + '/download', 400);
    await restore(filename, 400);
  }
  await restore('workspace-1999-01-02.json', 404);

  for (let i = 1; i <= 8; i++) await writeFile(path.join(dir, 'workspace-2001-01-0' + i + '.json'), before);
  await stopServer();
  await startServer();
  const dailyNames = async () => (await readdir(dir)).filter(name => /^workspace-\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort();
  assert.equal((await dailyNames()).length, 7);
  await api('PATCH', '/settings', 400, { backupRetentionDays: 0 });
  await api('PATCH', '/settings', 200, { backupRetentionDays: 2 });
  assert.deepEqual(await dailyNames(), ['workspace-2001-01-08.json', daily]);
  assert.equal(await (await download(first.filename)).text(), sampled);
  assert.equal(await (await download(safety.filename)).text(), reset);
  await api('POST', '/workspace/sample', 200, { confirm: true });
});

test('subject Markdown download includes saved notes, ordered checklists, local materials and scoped study totals', async () => {
  const data = await api('POST', '/workspace/sample', 200, { confirm: true });
  const subject = data.subjects[0];
  const notes = 'Read **Chapter 2**.\n\n- First proof\n- Second proof';
  await api('PATCH', '/subjects/' + subject.id, 200, { notes });
  const response = await fetch(origin + '/api/subjects/' + subject.id + '/export-md');
  assert.match(response.headers.get('content-disposition'), /data-structures\.md/);
  assert.match(response.headers.get('content-type'), /text\/markdown/);
  const md = await response.text();
  assert.ok(md.startsWith('# ' + subject.name + '\n'));
  assert.ok(md.includes(subject.description));
  assert.ok(md.includes('## Notes\n\n' + notes));
  assert.match(md, /Exported: \d{4}-\d{2}-\d{2}T/);
  const tasks = data.tasks.filter(t => t.subjectId === subject.id);
  assert.ok(md.includes('Completion: ' + tasks.filter(t => t.status === 'Done').length + ' of ' + tasks.length + ' tasks'));
  assert.match(md, /## Tasks & Roadmap[\s\S]+### In Progress[\s\S]+### Not Started[\s\S]+### Done/);
  for (const task of tasks) {
    const line = md.split('\n').find(line => line.startsWith('- [' + (task.status === 'Done' ? 'x' : ' ') + '] ' + task.title));
    for (const field of [task.priority, task.startDate, task.deadline, ...task.tags]) assert.ok(line.includes(field));
    for (const sub of task.subtasks) assert.ok(md.includes('  - [' + (sub.done ? 'x' : ' ') + '] ' + sub.title));
  }
  assert.ok(md.includes('[Binary search tree visualizer](https://visualgo.net/en/bst)'));
  assert.match(md, /graph-traversal\.md.*In Progress.*exam/);
  assert.ok(!md.includes(data.tasks.find(t => t.subjectId !== subject.id).title));
  const sessions = data.studySessions.filter(s => s.subjectId === subject.id);
  assert.ok(md.includes('Logged focus minutes: ' + sessions.reduce((sum, s) => sum + s.durationMinutes, 0)));
  assert.ok(md.includes('Sessions: ' + sessions.length));
  await api('GET', '/subjects/missing/export-md', 404);
});

test('API collections, item routes and replacement reject invalid inputs without changing the workspace', async () => {
  const before = await api('GET', '/workspace', 200);
  for (const [collection, id] of [['subjects', before.subjects[0].id], ['tasks', before.tasks[0].id],
    ['focus/quotes', before.focus.quotes[0].id], ['focus/playlist', before.focus.playlist[0].id], ['resources', null]]) {
    await api('POST', '/' + collection, 400, {});
    const methods = collection.startsWith('focus') ? ['PATCH', 'DELETE'] : ['GET', 'PATCH', 'PUT', 'DELETE'];
    for (const method of methods) {
      await api(method, '/' + collection + '/unknown', 404);
      await api(method, '/' + collection + '/bad%20id', 400);
    }
    if (id) await api('PATCH', '/' + collection + '/' + id, 400);
  }
  for (const [method, route] of [
    ['POST', '/import'], ['POST', '/study-sessions'], ['POST', '/workspace/reset'], ['POST', '/workspace/sample'],
    ['PATCH', '/settings'], ['POST', '/settings'], ['PUT', '/settings'], ['PATCH', '/focus'], ['PATCH', '/roadmap/order'],
    ['PATCH', '/focus/playlist/study/move'],
  ]) await api(method, route, 400);
  await api('PUT', '/tasks/' + before.tasks[0].id, 400, {});
  await api('PUT', '/subjects/' + before.subjects[0].id, 400, {});
  await api('PATCH', '/roadmap/order', 400, { roadmapOrder: ['unknown', 'also-unknown'] });
  await api('PATCH', '/focus/playlist/unknown/move', 404, { offset: 1 });
  await api('POST', '/tasks', 400, { title: 'Test', subjectId: 'unknown' });
  const session = { date: '2026-01-02', durationMinutes: 25, method: 'pomodoro', timestamp: '2026-01-02T10:00:00Z' };
  await api('POST', '/study-sessions', 400, { ...session, subjectId: 'unknown' });
  await api('POST', '/study-sessions', 400, { ...session, subjectId: before.subjects[0].id, taskId: 'unknown' });
  await api('GET', '/resources/unknown/file', 404);
  await api('GET', '/resources/bad%20id/file', 400);
  await api('GET', '/tasks?subjectId=bad%20id', 400);
  await api('GET', '/resources?taskId=bad%20id', 400);
  await api('POST', '/workspace/reset', 400, { confirm: false });
  await api('GET', '/unknown', 404);
  assert.deepEqual(await api('GET', '/workspace', 200), before);
});

test('in-flight Focus sessions keep their original subject after a move and deletion', async () => {
  const subject = await api('POST', '/subjects', 201, { name: 'Original' });
  const moved = await api('POST', '/subjects', 201, { name: 'New parent' });
  const task = await api('POST', '/tasks', 201, { title: 'Reading', subjectId: subject.id });
  await api('PATCH', '/tasks/' + task.id, 200, { subjectId: moved.id });
  await api('DELETE', '/subjects/' + subject.id, 204);
  const record = { id: 'in-flight', subjectId: subject.id, taskId: task.id, date: '2026-01-02',
    durationMinutes: 25, method: 'pomodoro', timestamp: '2026-01-02T10:00:00Z' };
  const saved = await api('POST', '/study-sessions', 201, record);
  assert.deepEqual(await api('POST', '/study-sessions', 200, record), saved);
  await api('POST', '/study-sessions', 400, { ...record, id: 'offline', method: 'manual' });
});

test('uploads survive backup and restore, and direct, cascading and workspace deletions remove their bytes', async () => {
  const files = () => readdir(path.join(directory, 'uploads'));
  const sample = async () => {
    const data = await api('POST', '/workspace/sample', 200, { confirm: true });
    const example = data.resources.find(item => item.type === 'file');
    const preview = await fetch(origin + example.fileUrl + '?preview=1');
    assert.match(await preview.text(), /Graph traversal practice/);
    await api('DELETE', '/resources/' + example.id, 204);
    await api('DELETE', '/trash', 204); // deletes are soft; empty the trash to remove the bytes
    return api('GET', '/workspace', 200);
  };
  let workspace = await sample();
  assert.equal(new Set(workspace.studySessions.map(item => item.date)).size, 30);
  assert.ok(workspace.tasks.every(task => task.startDate && task.deadline >= task.startDate));
  assert.ok(workspace.resources.every(item => workspace.tasks.some(task => task.id === item.taskId)));
  async function upload(subjectId, taskId, status) {
    const form = new FormData();
    form.set('subjectId', subjectId);
    if (taskId) form.set('taskId', taskId);
    form.set('file', new Blob(['study notes']), 'notes.txt');
    return api('POST', '/resources', status, form);
  }
  for (const mode of ['resource', 'task', 'subject', 'import', 'sample', 'reset']) {
    const task = workspace.tasks[0];
    const item = await upload(task.subjectId, task.id, 201);
    const stored = await files();
    assert.equal(stored.length, 1);
    await upload('missing', null, 400);
    assert.deepEqual(await files(), stored);
    const response = await fetch(origin + item.fileUrl);
    assert.equal(await response.text(), 'study notes');
    await api('PUT', '/resources/' + item.id, 400, {});
    if (mode === 'resource') await api('DELETE', '/resources/' + item.id, 204);
    if (mode === 'task') await api('DELETE', '/tasks/' + task.id, 204);
    if (mode === 'subject') await api('DELETE', '/subjects/' + task.subjectId, 204);
    if (['resource', 'task', 'subject'].includes(mode)) {
      // Soft deletes keep the bytes on disk until the trash is emptied.
      assert.deepEqual(await files(), stored);
      await api('DELETE', '/trash', 204);
    }
    if (mode === 'import') {
      const backup = await api('GET', '/export', 200);
      const invalid = structuredClone(backup);
      const file = invalid.resources.at(-1);
      invalid.resources.push({ ...file, id: 'bad-file', fileData: '?' });
      await api('POST', '/import', 400, invalid);
      assert.deepEqual(await files(), stored);
      await api('POST', '/import', 200, backup);
      assert.deepEqual(await (await fetch(origin + item.fileUrl)).text(), 'study notes');
      assert.ok(!(await files()).includes(stored[0]));
      await api('DELETE', '/resources/' + item.id, 204);
      await api('DELETE', '/trash', 204);
    }
    if (mode === 'sample') await sample();
    if (mode === 'reset') {
      const reset = await api('POST', '/workspace/reset', 200, { confirm: true });
      for (const key of ['subjects', 'tasks', 'resources', 'inbox', 'studySessions', 'roadmapOrder']) assert.deepEqual(reset[key], []);
      await api('POST', '/study-sessions', 409, { ...workspace.studySessions[0], workspaceId: workspace.workspaceId });
    }
    assert.deepEqual(await files(), []);
    workspace = await api('GET', '/workspace', 200);
  }
});

test('legacy workspace files migrate in place and version 1 backups still restore', async () => {
  const sample = await api('POST', '/workspace/sample', 200, { confirm: true });
  const pathToWorkspace = path.join(directory, 'workspace.json');
  const legacy = JSON.parse(await readFile(pathToWorkspace, 'utf8'));
  delete legacy.inbox;
  for (const resource of legacy.resources) {
    delete resource.tags;
    delete resource.readingStatus;
  }
  for (const task of legacy.tasks) delete task.tags;
  await stopServer();
  await writeFile(pathToWorkspace, JSON.stringify(legacy));
  await startServer();
  const result = await api('GET', '/workspace', 200);
  assert.deepEqual(result.inbox, []);
  assert.deepEqual(result.subjects, sample.subjects);
  assert.ok(result.tasks.every(item => !item.tags.length));
  assert.ok(result.resources.every(item => !item.tags.length && item.readingStatus === 'To Read'));
  assert.deepEqual(JSON.parse(await readFile(pathToWorkspace, 'utf8')).inbox, []);
  const imported = await api('POST', '/import', 200, legacy);
  assert.deepEqual(imported.subjects, sample.subjects);
  assert.deepEqual(imported.inbox, []);
  const file = imported.resources.find(item => item.type === 'file');
  assert.match(await (await fetch(origin + file.fileUrl + '?preview=1')).text(), /Graph traversal practice/);
});

test('Inbox filing, tag normalization and reading status round-trip with uploaded bytes', async () => {
  const reset = await api('POST', '/workspace/reset', 200, { confirm: true });
  assert.deepEqual(reset.inbox, []);
  const subject = await api('POST', '/subjects', 201, { name: 'Research', notes: 'Existing notes' });
  const subjectId = subject.id;
  const note = await api('POST', '/inbox', 201, { content: '  Find sources.  ' });
  await api('POST', '/inbox/' + note.id + '/move', 404, { type: 'note', subjectId: 'missing' });
  const appended = await api('POST', '/inbox/' + note.id + '/move', 200, { type: 'note', subjectId });
  assert.equal(appended.record.notes, 'Existing notes\n\nFind sources.');
  const web = await api('POST', '/inbox', 201, { content: 'www.example.com/reading' });
  assert.equal(web.type, 'link');
  const saved = await api('POST', '/inbox/' + web.id + '/move', 200, { subjectId, type: 'link', title: 'Reading' });
  const reading = await api('PATCH', '/resources/' + saved.record.id, 200, { tags: [' # EXAM ', '#exam', ' Reference '], readingStatus: 'Reviewed' });
  assert.deepEqual(reading.tags, ['exam', 'reference']);
  assert.equal(reading.readingStatus, 'Reviewed');
  await api('PATCH', '/resources/' + reading.id, 400, { readingStatus: 'Finished' });
  async function captureFile(name) {
    const upload = new FormData();
    upload.set('file', new Blob(['# Evidence\n\nText content']), name);
    return api('POST', '/inbox', 201, upload);
  }
  const file = await captureFile('evidence.md');
  const stored = await readdir(path.join(directory, 'uploads'));
  assert.equal(file.fileMeta.storageName, undefined);
  const move = await api('POST', '/inbox/' + file.id + '/move', 200,
    { subjectId, type: 'task', title: 'Review evidence', deadline: '2026-12-20', priority: 'High' });
  await api('POST', '/inbox/' + file.id + '/move', 404, { subjectId, type: 'file', title: 'Duplicate' });
  const task = await api('PATCH', '/tasks/' + move.record.id, 200, { tags: ['#Exam'] });
  assert.deepEqual(task.tags, ['exam']);
  assert.equal(task.priority, 'High');
  await Promise.all([
    api('PUT', '/tasks/' + task.id + '/tags/%23draft', 200),
    api('PUT', '/tasks/' + task.id + '/tags/Reference', 200),
  ]);
  const tagged = await api('GET', '/tasks/' + task.id, 200);
  assert.deepEqual(tagged.tags.toSorted(), ['draft', 'exam', 'reference']);
  const remaining = await api('DELETE', '/tasks/' + task.id + '/tags/Reference', 200);
  assert.deepEqual(remaining.tags.toSorted(), ['draft', 'exam']);
  assert.deepEqual(await readdir(path.join(directory, 'uploads')), stored);
  const [resource] = await api('GET', '/resources?taskId=' + task.id, 200);
  const preview = await fetch(origin + resource.fileUrl + '?preview=1');
  assert.match(preview.headers.get('content-type'), /text\/plain/);
  assert.match(await preview.text(), /Evidence/);
  const inboxFile = await captureFile('inbox.md');
  const backup = await api('GET', '/export', 200);
  await api('POST', '/workspace/reset', 200, { confirm: true });
  assert.deepEqual(await readdir(path.join(directory, 'uploads')), []);
  const restored = await api('POST', '/import', 200, backup);
  assert.equal(restored.resources.find(item => item.id === reading.id).readingStatus, 'Reviewed');
  assert.equal(restored.inbox[0].fileMeta.originalName, 'inbox.md');
  assert.match(await (await fetch(origin + inboxFile.fileUrl)).text(), /Evidence/);
  await api('DELETE', '/inbox/' + inboxFile.id, 204);
  assert.equal((await readdir(path.join(directory, 'uploads'))).length, 2);
  await api('DELETE', '/trash', 204);
  assert.equal((await readdir(path.join(directory, 'uploads'))).length, 1);
});

test('dailyPlans, capacity settings, subtasks, and recurring task rollover persist atomically and migrate legacy files', async () => {
  // Verify sample workspace includes subtasks, >= 2 recurring tasks, dailyCapacityMinutes, and varied durations
  const sample = await api('POST', '/workspace/sample', 200, { confirm: true });
  assert.equal(sample.settings.dailyCapacityMinutes, 240);
  assert.ok(sample.tasks.filter(task => task.subtasks.length > 0).length >= 3);
  assert.ok(sample.tasks.filter(task => task.recurrence?.enabled).length >= 2);
  assert.ok(new Set(sample.tasks.map(task => task.estimatedMinutes)).size >= 4);

  // Test legacy migration when dailyPlans, dailyCapacityMinutes, subtasks, and recurrence are missing
  const pathToWorkspace = path.join(directory, 'workspace.json');
  const legacy = JSON.parse(await readFile(pathToWorkspace, 'utf8'));
  delete legacy.dailyPlans;
  delete legacy.settings.dailyCapacityMinutes;
  for (const task of legacy.tasks) {
    delete task.subtasks;
    delete task.recurrence;
  }
  await stopServer();
  await writeFile(pathToWorkspace, JSON.stringify(legacy));
  await startServer();
  const migrated = await api('GET', '/workspace', 200);
  assert.deepEqual(migrated.dailyPlans, {});
  assert.equal(migrated.settings.dailyCapacityMinutes, 240);
  assert.ok(migrated.tasks.every(task => Array.isArray(task.subtasks) && task.subtasks.length === 0 && task.recurrence === null));

  // Capacity settings endpoint & validation
  await api('PATCH', '/settings/capacity', 400, { dailyCapacityMinutes: 0 });
  await api('PATCH', '/settings/capacity', 400, { dailyCapacityMinutes: 2000 });
  const updatedSettings = await api('PATCH', '/settings/capacity', 200, { dailyCapacityMinutes: 180 });
  assert.equal(updatedSettings.dailyCapacityMinutes, 180);

  // Daily plans endpoint, max-3 enforcement, and deletion pruning
  const [t1, t2, t3, t4] = migrated.tasks;
  await api('PUT', '/daily-plans/not-a-date', 400, { topThreeTaskIds: [] });
  await api('PUT', '/daily-plans/2026-12-09', 400, { topThreeTaskIds: [t1.id, t2.id, t3.id, t4.id] });
  await api('PUT', '/daily-plans/2026-12-09', 400, { topThreeTaskIds: [t1.id, t1.id] });
  await api('PUT', '/daily-plans/2026-12-09', 400, { topThreeTaskIds: ['missing-task'] });
  const plan = await api('PUT', '/daily-plans/2026-12-09', 200, { topThreeTaskIds: [t1.id, t2.id, t3.id] });
  assert.deepEqual(plan, { date: '2026-12-09', topThreeTaskIds: [t1.id, t2.id, t3.id], timeBlocks: [] });
  assert.deepEqual(await api('GET', '/daily-plans/2026-12-09', 200), plan);
  await api('DELETE', '/tasks/' + t2.id, 204);
  assert.deepEqual((await api('GET', '/daily-plans/2026-12-09', 200)).topThreeTaskIds, [t1.id, t3.id]);

  // Subtasks CRUD and reordering
  const subA = await api('POST', '/tasks/' + t1.id + '/subtasks', 201, { title: '  Outline sections  ' });
  const subB = await api('POST', '/tasks/' + t1.id + '/subtasks', 201, { title: 'Draft intro', done: true });
  const subC = await api('POST', '/tasks/' + t1.id + '/subtasks', 201, { title: 'Polish conclusion' });
  assert.equal(subA.title, 'Outline sections');
  assert.equal(subA.done, false);
  const editedSubA = await api('PATCH', '/tasks/' + t1.id + '/subtasks/' + subA.id, 200, { title: 'Outline all sections', done: true });
  assert.equal(editedSubA.title, 'Outline all sections');
  assert.equal(editedSubA.done, true);
  const movedList = await api('PATCH', '/tasks/' + t1.id + '/subtasks/' + subC.id + '/move', 200, { offset: -1 });
  assert.deepEqual(movedList.map(s => s.id), [subA.id, subC.id, subB.id]);
  const orderedList = await api('PATCH', '/tasks/' + t1.id + '/subtasks/order', 200, { subtaskIds: [subB.id, subA.id, subC.id] });
  assert.deepEqual(orderedList.map(s => s.id), [subB.id, subA.id, subC.id]);
  await api('DELETE', '/tasks/' + t1.id + '/subtasks/' + subC.id, 204);
  assert.equal((await api('GET', '/tasks/' + t1.id, 200)).subtasks.length, 2);

  // Recurring task creation, rollover on completion, subtask reset, and stop repeating
  const recurring = await api('POST', '/tasks', 201, {
    subjectId: migrated.subjects[0].id,
    title: 'Weekday flashcards',
    startDate: '2026-12-11',
    deadline: '2026-12-11',
    estimatedMinutes: 30,
    subtasks: [{ title: 'Deck A', done: true }, { title: 'Deck B', done: true }],
    recurrence: { enabled: true, frequency: 'weekdays' },
  });
  assert.equal(recurring.recurrence.frequency, 'weekdays');

  const rolled = await api('POST', '/tasks/' + recurring.id + '/complete', 200, { completedDate: '2026-12-11' });
  assert.equal(rolled.rolledOver, true);
  assert.equal(rolled.nextDate, '2026-12-14');
  assert.equal(rolled.task.status, 'Not Started');
  assert.equal(rolled.task.startDate, '2026-12-14');
  assert.equal(rolled.task.deadline, '2026-12-14');
  assert.equal(rolled.task.recurrence.lastCompletedDate, '2026-12-11');
  assert.ok(rolled.task.subtasks.every(s => s.done === false));

  // Backup export & import preserves dailyPlans, subtasks, recurrence, and dailyCapacityMinutes
  const backup = await api('GET', '/export', 200);
  const restored = await api('POST', '/import', 200, backup);
  assert.equal(restored.settings.dailyCapacityMinutes, 180);
  assert.deepEqual(restored.dailyPlans['2026-12-09'].topThreeTaskIds, [t1.id, t3.id]);
  const restoredRecurring = restored.tasks.find(item => item.id === recurring.id);
  assert.equal(restoredRecurring.recurrence.lastCompletedDate, '2026-12-11');

  // Stop repeating permanently
  const stopped = await api('POST', '/tasks/' + recurring.id + '/stop-recurrence', 200, { markDone: true });
  assert.equal(stopped.recurrence, null);
  assert.equal(stopped.status, 'Done');
});

test('Focus Studio upgrades: parkingLot, ambientVolumes, and session check-ins migrate and persist atomically', async () => {
  const sample = await api('POST', '/workspace/sample', 200, { confirm: true });
  assert.deepEqual(sample.parkingLot, []);
  assert.deepEqual(sample.settings.ambientVolumes, { brownNoise: 0, rain: 0, whiteNoise: 0 });
  assert.ok(sample.studySessions.every(item => typeof item.summary === 'string' && (item.focusRating === null || (item.focusRating >= 1 && item.focusRating <= 5))));

  // Simulate legacy workspace.json missing parkingLot, ambientVolumes, and session summary/focusRating
  const pathToWorkspace = path.join(directory, 'workspace.json');
  const legacy = JSON.parse(await readFile(pathToWorkspace, 'utf8'));
  delete legacy.parkingLot;
  delete legacy.settings.ambientVolumes;
  for (const session of legacy.studySessions) {
    delete session.summary;
    delete session.focusRating;
  }
  await stopServer();
  await writeFile(pathToWorkspace, JSON.stringify(legacy));
  await startServer();
  const migrated = await api('GET', '/workspace', 200);
  assert.deepEqual(migrated.parkingLot, []);
  assert.deepEqual(migrated.settings.ambientVolumes, { brownNoise: 0, rain: 0, whiteNoise: 0 });
  assert.ok(migrated.studySessions.every(item => item.summary === '' && item.focusRating === null));

  // Ambient volumes validation & persistence
  await api('PATCH', '/settings', 400, { ambientVolumes: 'loud' });
  await api('PATCH', '/settings', 400, { ambientVolumes: { rain: 120 } });
  await api('PATCH', '/settings', 400, { ambientVolumes: { brownNoise: -5 } });
  const updatedSettings = await api('PATCH', '/settings', 200, { ambientVolumes: { brownNoise: 40, rain: 65 } });
  assert.deepEqual(updatedSettings.ambientVolumes, { brownNoise: 40, rain: 65, whiteNoise: 0 });
  const updatedTheme = await api('PATCH', '/settings', 200, { theme: 'dark' });
  assert.deepEqual(updatedTheme.ambientVolumes, { brownNoise: 40, rain: 65, whiteNoise: 0 });

  // Parking Lot CRUD + Send to Inbox
  await api('POST', '/parking-lot', 400, { text: '   ' });
  await api('DELETE', '/parking-lot', 400);
  const thoughtA = await api('POST', '/parking-lot', 201, { text: '  Email advisor about lab hours  ' });
  assert.equal(thoughtA.text, 'Email advisor about lab hours');
  assert.equal(thoughtA.resolved, false);
  const thoughtB = await api('POST', '/parking-lot', 201, { text: 'https://example.com/focus-article' });
  const thoughtC = await api('POST', '/parking-lot', 201, { text: 'Buy notebook refills' });

  const resolvedA = await api('PATCH', '/parking-lot/' + thoughtA.id, 200, { resolved: true });
  assert.equal(resolvedA.resolved, true);

  const movedB = await api('POST', '/parking-lot/' + thoughtB.id + '/send-to-inbox', 201);
  assert.equal(movedB.inboxItem.type, 'link');
  assert.equal(movedB.inboxItem.url, 'https://example.com/focus-article');
  assert.equal(movedB.removedId, thoughtB.id);

  await api('DELETE', '/parking-lot/' + thoughtC.id, 204);
  const remainingLot = await api('GET', '/parking-lot', 200);
  assert.deepEqual(remainingLot.map(item => item.id), [thoughtA.id]);

  // Study session check-in PATCH + validation
  const subjectId = migrated.subjects[0].id;
  const session = await api('POST', '/study-sessions', 201, {
    id: 'checkin-session',
    subjectId,
    taskId: null,
    date: '2026-12-09',
    durationMinutes: 25,
    method: 'pomodoro',
    timestamp: '2026-12-09T10:00:00Z',
  });
  assert.equal(session.summary, '');
  assert.equal(session.focusRating, null);

  await api('PATCH', '/study-sessions/' + session.id, 400, {});
  await api('PATCH', '/study-sessions/' + session.id, 400, { focusRating: 6 });
  await api('PATCH', '/study-sessions/' + session.id, 400, { focusRating: 0 });
  await api('PATCH', '/study-sessions/unknown', 404, { summary: 'Test' });
  const checkedIn = await api('PATCH', '/study-sessions/' + session.id, 200, {
    summary: '  Finished binary tree traversal notes  ',
    focusRating: 5,
  });
  assert.equal(checkedIn.summary, 'Finished binary tree traversal notes');
  assert.equal(checkedIn.focusRating, 5);

  // Backup export & import round-trip preserves parkingLot, ambientVolumes, and session check-ins
  const backup = await api('GET', '/export', 200);
  const restored = await api('POST', '/import', 200, backup);
  assert.deepEqual(restored.settings.ambientVolumes, { brownNoise: 40, rain: 65, whiteNoise: 0 });
  assert.equal(restored.parkingLot.length, 1);
  assert.equal(restored.parkingLot[0].resolved, true);
  const restoredSession = restored.studySessions.find(item => item.id === 'checkin-session');
  assert.equal(restoredSession.summary, 'Finished binary tree traversal notes');
  assert.equal(restoredSession.focusRating, 5);

  // Clear archived parking lot items
  await api('DELETE', '/parking-lot?resolved=true', 204);
  assert.deepEqual(await api('GET', '/parking-lot', 200), []);
});

test('Retention upgrade: reviewQueue, weeklyReviews, and studyGoals migrate, validate, and persist atomically', async () => {
  const sample = await api('POST', '/workspace/sample', 200, { confirm: true });
  assert.deepEqual(sample.settings.studyGoals, { dailyMinutes: 120, weeklyMinutes: 720 });
  assert.ok(sample.reviewQueue.length >= 5);
  assert.ok(sample.weeklyReviews.length >= 1);

  // Simulate legacy workspace.json missing reviewQueue, weeklyReviews, and studyGoals
  const pathToWorkspace = path.join(directory, 'workspace.json');
  const legacy = JSON.parse(await readFile(pathToWorkspace, 'utf8'));
  delete legacy.reviewQueue;
  delete legacy.weeklyReviews;
  delete legacy.settings.studyGoals;
  await stopServer();
  await writeFile(pathToWorkspace, JSON.stringify(legacy));
  await startServer();
  const migrated = await api('GET', '/workspace', 200);
  assert.deepEqual(migrated.reviewQueue, []);
  assert.deepEqual(migrated.weeklyReviews, []);
  assert.deepEqual(migrated.settings.studyGoals, { dailyMinutes: 120, weeklyMinutes: 720 });

  // Study goals validation & persistence
  await api('PATCH', '/settings/goals', 400, { dailyMinutes: 0 });
  await api('PATCH', '/settings/goals', 400, { weeklyMinutes: 20000 });
  const updatedGoals = await api('PATCH', '/settings/goals', 200, { dailyMinutes: 90, weeklyMinutes: 600 });
  assert.deepEqual(updatedGoals.studyGoals, { dailyMinutes: 90, weeklyMinutes: 600 });

  // Review Queue CRUD, deduplication, spaced-repetition grading, and cascade delete
  const subject = migrated.subjects[0];
  const material = migrated.resources.find(item => item.subjectId === subject.id);
  await api('POST', '/review-queue', 400, { title: '', subjectId: subject.id });
  await api('POST', '/review-queue', 400, { title: 'Bad ref', subjectId: subject.id, refType: 'link', refId: 'missing' });

  const customItem = await api('POST', '/review-queue', 201, {
    title: 'Active recall on graph BFS',
    subjectId: subject.id,
    refType: 'custom',
    nextReviewDate: '2026-12-09',
  });
  assert.equal(customItem.stage, 0);

  const noteItem = await api('POST', '/review-queue', 201, {
    title: subject.name + ' · Subject notes',
    subjectId: subject.id,
    refType: 'note',
    refId: subject.id,
    nextReviewDate: '2026-12-09',
  });
  // Flagging same subject note twice returns existing entry without duplicating
  const duplicateNote = await api('POST', '/review-queue', 200, {
    title: subject.name + ' · Subject notes',
    subjectId: subject.id,
    refType: 'note',
    refId: subject.id,
  });
  assert.equal(duplicateNote.id, noteItem.id);

  const matItem = await api('POST', '/review-queue', 201, {
    title: material.title,
    subjectId: material.subjectId,
    refType: material.type,
    refId: material.id,
    nextReviewDate: '2026-12-09',
  });

  await api('POST', '/review-queue/' + customItem.id + '/grade', 400, { result: 'maybe' });
  const graded1 = await api('POST', '/review-queue/' + customItem.id + '/grade', 200, { result: 'good', date: '2026-12-09' });
  assert.equal(graded1.stage, 1);
  assert.equal(graded1.nextReviewDate, '2026-12-12');
  const graded2 = await api('POST', '/review-queue/' + customItem.id + '/grade', 200, { result: 'good', date: '2026-12-12' });
  assert.equal(graded2.stage, 2);
  assert.equal(graded2.nextReviewDate, '2026-12-19');
  const reset = await api('POST', '/review-queue/' + customItem.id + '/grade', 200, { result: 'again', date: '2026-12-19' });
  assert.equal(reset.stage, 0);
  assert.equal(reset.nextReviewDate, '2026-12-20');
  assert.equal(reset.history.length, 3);

  // Deleting a material removes its linked reviewQueue entry
  await api('DELETE', '/resources/' + material.id, 204);
  const queueAfterDelete = await api('GET', '/review-queue', 200);
  assert.ok(!queueAfterDelete.some(item => item.id === matItem.id));

  // Weekly Reviews API & validation
  await api('PUT', '/weekly-reviews/invalid-week', 400, { wins: 'test' });
  const emptyWeek = await api('GET', '/weekly-reviews/2026-W50', 200);
  assert.equal(emptyWeek.wins, '');
  const savedWeek = await api('PUT', '/weekly-reviews/2026-W50', 200, {
    wins: 'Shipped spaced repetition queue',
    blockers: 'Late night debugging',
    nextWeekFocus: 'Consistent daily 2h focus blocks',
  });
  assert.equal(savedWeek.weekKey, '2026-W50');
  assert.equal(savedWeek.wins, 'Shipped spaced repetition queue');

  // Backup export & import round-trip preserves reviewQueue, weeklyReviews, and studyGoals
  const backup = await api('GET', '/export', 200);
  const restored = await api('POST', '/import', 200, backup);
  assert.deepEqual(restored.settings.studyGoals, { dailyMinutes: 90, weeklyMinutes: 600 });
  assert.equal(restored.reviewQueue.find(item => item.id === customItem.id).history.length, 3);
  assert.equal(restored.weeklyReviews.find(item => item.weekKey === '2026-W50').nextWeekFocus, 'Consistent daily 2h focus blocks');
});

test('Quick Recall grades persist across restart and both restore paths while notes export verbatim', async () => {
  const { workspaceId } = await api('GET', '/workspace', 200);
  const notes = 'Existing plain text.\n\nQ: First?\nA: Answer.';
  const subject = await api('POST', '/subjects', 201, { name: 'Recall', notes });
  assert.equal(subject.flashcardStats, undefined);
  const id = createHash('sha256').update(JSON.stringify(['First?', 'Answer.'])).digest('hex');
  const route = '/subjects/' + subject.id + '/flashcards/' + id + '/review';
  const grade = { workspaceId, result: 'good', reviewedAt: '2026-12-09T09:00:00.000Z' };
  await api('PUT', route, 409, { ...grade, workspaceId: 'old' });
  await api('PUT', route, 400, { ...grade, result: 'invalid' });
  await api('PUT', route.replace(id, '0'.repeat(64)), 409, grade);
  assert.equal((await api('PUT', route, 200, grade)).streak, 1);
  assert.equal((await api('PUT', route, 200, grade)).streak, 1);
  assert.equal((await api('PUT', route, 200, { ...grade, reviewedAt: '2026-12-10' })).streak, 2);
  const last = await api('PUT', route, 200, { ...grade, result: 'again', reviewedAt: '2026-12-11' });
  assert.equal(last.streak, 0);
  await api('PUT', route, 409, grade);
  const snapshot = await api('POST', '/backups/now', 201);
  const portable = await api('GET', '/export', 200);
  await stopServer();
  await startServer();
  for (const state of [await api('GET', '/workspace', 200), await api('POST', '/import', 200, portable),
    await api('POST', '/backups/' + snapshot.filename + '/restore', 200)]) {
    const restored = state.subjects.find(s => s.id === subject.id);
    assert.deepEqual(restored.flashcardStats, { [id]: last });
    assert.equal(restored.notes, notes);
  }
  const markdown = await (await fetch(origin + '/api/subjects/' + subject.id + '/export-md')).text();
  assert.ok(markdown.includes('## Notes\n\n' + notes));
  await api('PATCH', '/subjects/' + subject.id, 400, { flashcardStats: { invalid: {} } });
});

test('Visual Scheduling & Execution Suite: timeBlocks, Needs Review Kanban status, milestones, and templates migrate and persist atomically', async () => {
  await api('POST', '/workspace/reset', 200, { confirm: true });

  // Simulate legacy workspace.json missing milestones, templates, and dailyPlans[date].timeBlocks
  const pathToWorkspace = path.join(directory, 'workspace.json');
  const subject = await api('POST', '/subjects', 201, { name: 'Algorithms', color: 'sage', notes: '# Lecture 1' });
  const task1 = await api('POST', '/tasks', 201, {
    subjectId: subject.id,
    title: 'Implement Dijkstra',
    priority: 'High',
    estimatedMinutes: 90,
    startDate: '2026-12-09',
    deadline: '2026-12-12',
  });
  const task2 = await api('POST', '/tasks', 201, {
    subjectId: subject.id,
    title: 'Proof of correctness',
    priority: 'Medium',
    estimatedMinutes: 60,
    startDate: '2026-12-12',
    deadline: '2026-12-16',
  });

  const legacy = JSON.parse(await readFile(pathToWorkspace, 'utf8'));
  delete legacy.milestones;
  delete legacy.templates;
  legacy.dailyPlans = { '2026-12-09': { topThreeTaskIds: [task1.id] } };
  await stopServer();
  await writeFile(pathToWorkspace, JSON.stringify(legacy));
  await startServer();

  const migrated = await api('GET', '/workspace', 200);
  assert.deepEqual(migrated.milestones, []);
  assert.equal(migrated.templates.length, 2);
  assert.deepEqual(migrated.templates.map(t => t.name), ['University Course', 'Personal Project']);
  assert.deepEqual(migrated.dailyPlans['2026-12-09'], {
    topThreeTaskIds: [task1.id],
    timeBlocks: [],
  });

  // Feature 1: Daily Time Blocking CRUD & validation
  await api('POST', '/daily-plans/2026-12-09/time-blocks', 400, { title: 'Bad slot', startHour: 9.25, durationMinutes: 60 });
  await api('POST', '/daily-plans/2026-12-09/time-blocks', 400, { title: 'Past midnight', startHour: 23.5, durationMinutes: 60 });
  const tbTask = await api('POST', '/daily-plans/2026-12-09/time-blocks', 201, {
    taskId: task1.id,
    startHour: 9.5,
    durationMinutes: 90,
  });
  assert.equal(tbTask.title, 'Implement Dijkstra');
  assert.equal(tbTask.subjectId, subject.id);
  assert.equal(tbTask.startHour, 9.5);
  assert.equal(tbTask.durationMinutes, 90);

  const tbCustom = await api('POST', '/daily-plans/2026-12-09/time-blocks', 201, {
    title: 'Office Hours',
    subjectId: subject.id,
    startHour: 14,
    durationMinutes: 60,
  });
  assert.equal(tbCustom.taskId, null);

  // Updating Top 3 Priorities preserves existing timeBlocks
  const updatedPlan = await api('PUT', '/daily-plans/2026-12-09', 200, { topThreeTaskIds: [task1.id, task2.id] });
  assert.equal(updatedPlan.timeBlocks.length, 2);

  // Rescheduling & resizing a block
  const resized = await api('PATCH', '/daily-plans/2026-12-09/time-blocks/' + tbTask.id, 200, {
    startHour: 10,
    durationMinutes: 120,
  });
  assert.equal(resized.startHour, 10);
  assert.equal(resized.durationMinutes, 120);

  // Deleting a time block keeps the underlying task intact
  await api('DELETE', '/daily-plans/2026-12-09/time-blocks/' + tbTask.id, 204);
  const stillExists = await api('GET', '/tasks/' + task1.id, 200);
  assert.equal(stillExists.title, 'Implement Dijkstra');
  assert.equal((await api('GET', '/daily-plans/2026-12-09/time-blocks', 200)).length, 1);

  // Feature 2: Kanban "Needs Review" status support
  const needsReview = await api('PATCH', '/tasks/' + task1.id, 200, { status: 'Needs Review' });
  assert.equal(needsReview.status, 'Needs Review');
  const md = await (await fetch(origin + '/api/subjects/' + subject.id + '/export-md')).text();
  assert.match(md, /### Needs Review[\s\S]+Implement Dijkstra/);

  // Feature 3: Milestones CRUD & subject unlinking
  await api('POST', '/milestones', 400, { title: 'Missing date' });
  const milestone = await api('POST', '/milestones', 201, {
    title: 'Algorithms Final Exam',
    targetDate: '2026-12-23',
    subjectId: subject.id,
  });
  assert.equal(milestone.color, 'sage');
  const editedMilestone = await api('PATCH', '/milestones/' + milestone.id, 200, {
    title: 'Algorithms Comprehensive Final',
    color: 'lavender',
  });
  assert.equal(editedMilestone.color, 'lavender');

  // Feature 4: Save existing Subject as Template & Create Subject from Template
  const savedTemplate = await api('POST', '/templates/from-subject/' + subject.id, 201, {});
  assert.equal(savedTemplate.name, 'Algorithms Template');
  assert.equal(savedTemplate.defaultNotes, '# Lecture 1');
  assert.equal(savedTemplate.defaultTasks.length, 2);
  assert.equal(savedTemplate.defaultTasks[0].offsetDaysFromStart, 3);
  assert.equal(savedTemplate.defaultTasks[1].offsetDaysFromStart, 7);

  const fromTemplate = await api('POST', '/subjects/from-template', 201, {
    templateId: savedTemplate.id,
    name: 'Advanced Algorithms',
    color: 'sky',
    startDate: '2026-12-10',
  });
  assert.equal(fromTemplate.subject.name, 'Advanced Algorithms');
  assert.equal(fromTemplate.subject.notes, '# Lecture 1');
  assert.equal(fromTemplate.tasks.length, 2);
  assert.equal(fromTemplate.tasks[0].deadline, '2026-12-13');
  assert.equal(fromTemplate.tasks[1].deadline, '2026-12-17');

  // Portable backup export & import preserves timeBlocks, Needs Review, milestones, and templates
  const backup = await api('GET', '/export', 200);
  const restored = await api('POST', '/import', 200, backup);
  assert.equal(restored.dailyPlans['2026-12-09'].timeBlocks.length, 1);
  assert.equal(restored.tasks.find(t => t.id === task1.id).status, 'Needs Review');
  assert.equal(restored.milestones.length, 1);
  assert.equal(restored.templates.length, 3);

  // Deleting linked subject unlinks milestone without deleting the milestone
  await api('DELETE', '/subjects/' + subject.id, 204);
  const unlinkedMilestone = await api('GET', '/milestones/' + milestone.id, 200);
  assert.equal(unlinkedMilestone.subjectId, null);
  await api('DELETE', '/milestones/' + milestone.id, 204);
  assert.deepEqual(await api('GET', '/milestones', 200), []);
});

test('Subject covers, themePreset, and fontFamily migrate, upload/cleanup cleanly, and round-trip in backups', async () => {
  await api('POST', '/workspace/reset', 200, { confirm: true });
  const subject = await api('POST', '/subjects', 201, { name: 'Botany', color: 'sage' });
  assert.equal(subject.coverImage, null);

  // Legacy migration: missing coverImage, themePreset, fontFamily (with dark theme -> notion-dark)
  const pathToWorkspace = path.join(directory, 'workspace.json');
  const legacy = JSON.parse(await readFile(pathToWorkspace, 'utf8'));
  delete legacy.subjects[0].coverImage;
  legacy.settings.theme = 'dark';
  delete legacy.settings.themePreset;
  delete legacy.settings.fontFamily;
  await stopServer();
  await writeFile(pathToWorkspace, JSON.stringify(legacy));
  await startServer();

  const migrated = await api('GET', '/workspace', 200);
  assert.equal(migrated.subjects[0].coverImage, null);
  assert.equal(migrated.settings.theme, 'dark');
  assert.equal(migrated.settings.themePreset, 'notion-dark');
  assert.equal(migrated.settings.fontFamily, 'sans');

  // Theme presets & typography settings validation and persistence
  await api('PATCH', '/settings', 400, { themePreset: 'neon-invalid' });
  await api('PATCH', '/settings', 400, { fontFamily: 'comic-sans' });
  const nord = await api('PATCH', '/settings', 200, { themePreset: 'nord', fontFamily: 'serif' });
  assert.equal(nord.theme, 'dark');
  assert.equal(nord.themePreset, 'nord');
  assert.equal(nord.fontFamily, 'serif');
  const paper = await api('PATCH', '/settings', 200, { themePreset: 'warm-paper', fontFamily: 'mono' });
  assert.equal(paper.theme, 'light');
  assert.equal(paper.themePreset, 'warm-paper');
  assert.equal(paper.fontFamily, 'mono');

  // Curated gradient cover
  await api('POST', '/subjects/' + subject.id + '/cover', 400, { coverImage: 'gradient:nope' });
  const withGrad = await api('POST', '/subjects/' + subject.id + '/cover', 200, { coverImage: 'gradient:sage-mist' });
  assert.equal(withGrad.coverImage, 'gradient:sage-mist');

  // Local PNG cover upload, validation, serving, and automatic cleanup on replace/remove
  const uploadFiles = () => readdir(path.join(directory, 'uploads'));
  const badForm = new FormData();
  badForm.set('file', new Blob(['not an image']), 'bad.txt');
  await api('POST', '/subjects/' + subject.id + '/cover', 400, badForm);
  assert.deepEqual(await uploadFiles(), []);

  // Minimal valid 1x1 PNG bytes
  const pngBytes = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex',
  );
  const imgForm = new FormData();
  imgForm.set('file', new Blob([pngBytes], { type: 'image/png' }), 'cover.png');
  const uploaded = await api('POST', '/subjects/' + subject.id + '/cover', 200, imgForm);
  assert.match(uploaded.coverImage, /^[a-f0-9-]{36}$/i);
  assert.deepEqual(await uploadFiles(), [uploaded.coverImage]);

  const coverResp = await fetch(origin + '/api/subjects/' + subject.id + '/cover');
  assert.equal(coverResp.status, 200);
  assert.equal(coverResp.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await coverResp.arrayBuffer()), pngBytes);

  // Portable backup export & import round-trips uploaded cover image and settings
  const backup = await api('GET', '/export', 200);
  await api('DELETE', '/subjects/' + subject.id + '/cover', 200);
  assert.deepEqual(await uploadFiles(), []);
  assert.equal((await api('GET', '/subjects/' + subject.id, 200)).coverImage, null);

  const restored = await api('POST', '/import', 200, backup);
  assert.equal(restored.settings.themePreset, 'warm-paper');
  assert.equal(restored.settings.fontFamily, 'mono');
  const restoredCover = restored.subjects.find(s => s.id === subject.id).coverImage;
  assert.match(restoredCover, /^[a-f0-9-]{36}$/i);
  assert.deepEqual(await uploadFiles(), [restoredCover]);
  const restoredResp = await fetch(origin + '/api/subjects/' + subject.id + '/cover');
  assert.equal(restoredResp.status, 200);
  assert.deepEqual(Buffer.from(await restoredResp.arrayBuffer()), pngBytes);

  // Replacing uploaded cover with a preset gradient cleans up the uploaded file
  await api('POST', '/subjects/' + subject.id + '/cover', 200, { coverImage: 'gradient:deep-pine' });
  assert.deepEqual(await uploadFiles(), []);
});
