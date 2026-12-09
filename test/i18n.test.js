import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import {
  getLanguage, getLocale, messages, priorityLabel, readingStatusLabel,
  setLanguage, statusLabel, t, trashTypeLabel,
} from '../public/js/i18n.js';

test('i18n dictionary has 100% key parity between English and Vietnamese', () => {
  const enKeys = Object.keys(messages.en);
  const viKeys = Object.keys(messages.vi);
  const missingInVi = enKeys.filter(key => !Object.hasOwn(messages.vi, key) || !messages.vi[key]);
  const extraInVi = viKeys.filter(key => !Object.hasOwn(messages.en, key));
  assert.deepEqual(missingInVi, [], 'Missing Vietnamese keys: ' + missingInVi.join(', '));
  assert.deepEqual(extraInVi, [], 'Extra Vietnamese keys without English counterpart: ' + extraInVi.join(', '));
});

test('t() supports interpolation, locale switching, and safe fallback without mutating enum values', () => {
  setLanguage('en');
  assert.equal(getLanguage(), 'en');
  assert.equal(getLocale(), 'en-US');
  assert.equal(t('tasks.dueIn', { days: 3 }), 'Due in 3d');
  assert.equal(statusLabel('Not Started'), 'Not Started');
  assert.equal(priorityLabel('High'), 'High');
  assert.equal(readingStatusLabel('Reviewed'), 'Reviewed');

  setLanguage('vi');
  assert.equal(getLanguage(), 'vi');
  assert.equal(getLocale(), 'vi-VN');
  assert.equal(t('tasks.dueIn', { days: 3 }), 'Còn 3 ngày');
  assert.equal(statusLabel('Not Started'), 'Chưa làm');
  assert.equal(statusLabel('In Progress'), 'Đang làm');
  assert.equal(statusLabel('Needs Review'), 'Cần ôn lại');
  assert.equal(statusLabel('Done'), 'Hoàn thành');
  assert.equal(priorityLabel('Low'), 'Thấp');
  assert.equal(priorityLabel('Medium'), 'Trung bình');
  assert.equal(priorityLabel('High'), 'Cao');
  assert.equal(readingStatusLabel('To Read'), 'Chưa xem');
  assert.equal(readingStatusLabel('In Progress'), 'Đang đọc');
  assert.equal(readingStatusLabel('Reviewed'), 'Đã xong');
  assert.equal(trashTypeLabel('subject'), 'Môn học');
  assert.equal(t('nonexistent.key'), 'nonexistent.key');

  setLanguage('en');
});

let directory, server, origin;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'study-desk-i18n-'));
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
  const response = await fetch(origin + '/api' + route, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = response.status === 204 ? null : await response.json();
  assert.equal(response.status, status, method + ' ' + route + ' ' + JSON.stringify(result));
  return result;
}

test('settings.language defaults to en on migration, validates en|vi, and persists atomically', async () => {
  const initial = await api('GET', '/workspace', 200);
  assert.equal(initial.settings.language, 'en');

  await api('PATCH', '/settings', 400, { language: 'fr' });
  const updated = await api('PATCH', '/settings', 200, { language: 'vi' });
  assert.equal(updated.language, 'vi');

  // Verify persistence in workspace.json and that stored task enums remain English
  const onDisk = JSON.parse(await readFile(path.join(directory, 'workspace.json'), 'utf8'));
  assert.equal(onDisk.settings.language, 'vi');
  assert.ok(onDisk.tasks.every(task => ['Not Started', 'In Progress', 'Needs Review', 'Done'].includes(task.status)));

  // Legacy migration when settings.language is missing
  delete onDisk.settings.language;
  await stopServer();
  await writeFile(path.join(directory, 'workspace.json'), JSON.stringify(onDisk));
  await startServer();
  const migrated = await api('GET', '/workspace', 200);
  assert.equal(migrated.settings.language, 'en');
});
