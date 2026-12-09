import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, open, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { studyDate } from './public/js/study.js';

const dailyName = /^workspace-\d{4}-\d{2}-\d{2}\.json$/;
const timedName = /^(?:workspace|pre-restore)-\d{4}-\d{2}-\d{2}-\d{6}(?:-\d+)?\.json$/;
const recognized = name => dailyName.test(name) || timedName.test(name);
const missing = () => Object.assign(new Error('Backup not found.'), { status: 404 });

async function inspect(file) {
  try {
    return await lstat(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function copyAndSync(source, destination) {
  await copyFile(source, destination, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL);
  const handle = await open(destination, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export function createLocalBackups(dataDir, getUploads) {
  const directory = path.join(dataDir, 'backups');
  let lastPruned;

  async function checkDirectory() {
    let stat = await inspect(directory);
    if (!stat) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      stat = await lstat(directory);
    }
    if (!stat.isDirectory()) throw new Error('Expected a local backups directory.');
  }

  function backupPath(filename) {
    if (!recognized(filename)) throw Object.assign(new Error('Invalid backup filename.'), { status: 400 });
    return path.join(directory, filename);
  }

  async function metadata(filename) {
    const stat = await inspect(backupPath(filename));
    if (!stat?.isFile()) throw missing();
    const kind = dailyName.test(filename) ? 'daily' : filename.startsWith('pre-restore-') ? 'pre-restore' : 'manual';
    return { filename, kind, createdAt: (stat.birthtimeMs > 0 ? stat.birthtime : stat.mtime).toISOString(), size: stat.size };
  }

  async function list() {
    await checkDirectory();
    const entries = await readdir(directory, { withFileTypes: true });
    const backups = await Promise.all(entries.filter(e => e.isFile() && recognized(e.name)).map(e => metadata(e.name)));
    return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.filename.localeCompare(a.filename));
  }

  async function read(filename) {
    await checkDirectory();
    const file = backupPath(filename);
    const entry = await inspect(file);
    if (!entry?.isFile()) throw missing();
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.ino !== entry.ino || stat.dev !== entry.dev) throw missing();
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  }

  async function save(filename) {
    // Publish the JSON only after all referenced attachments are independently recoverable.
    const target = backupPath(filename);
    const temporary = path.join(directory, '.' + randomUUID() + '.tmp');
    const files = target + '.files';
    let createdFiles = false;
    try {
      const bytes = await readFile(path.join(dataDir, 'workspace.json'));
      const uploads = getUploads(JSON.parse(bytes));
      if (uploads.length) {
        createdFiles = Boolean(await mkdir(files, { recursive: true, mode: 0o700 }));
        if (!(await lstat(files)).isDirectory()) throw new Error('Expected a snapshot attachment directory.');
        for (const source of new Set(uploads)) {
          if (!(await lstat(source)).isFile()) throw new Error('Expected a regular upload file.');
          await copyAndSync(source, temporary);
          await rename(temporary, path.join(files, path.basename(source)));
        }
      }
      await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600, flush: true });
      await rename(temporary, target);
    } catch (error) {
      if (createdFiles) await rm(files, { recursive: true, force: true });
      throw error;
    } finally {
      await rm(temporary, { force: true });
    }
    return metadata(filename);
  }

  async function snapshot(prefix) {
    await checkDirectory();
    const now = new Date();
    const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join('');
    const base = prefix + '-' + studyDate(now) + '-' + time;
    let filename = base + '.json';
    for (let suffix = 1; await inspect(backupPath(filename)); suffix++) {
      filename = base + '-' + suffix + '.json';
    }
    return save(filename);
  }

  async function ensureDaily(retention) {
    await checkDirectory();
    const filename = 'workspace-' + studyDate() + '.json';
    const target = backupPath(filename);
    const existing = await inspect(target);
    if (existing && !existing.isFile()) throw missing();
    if (!existing) await save(filename);
    const key = filename + '/' + retention;
    if (existing && lastPruned === key) return;
    const entries = await readdir(directory, { withFileTypes: true });
    const daily = entries.filter(e => e.isFile() && dailyName.test(e.name)).map(e => e.name).sort().reverse();
    for (const name of daily.slice(retention)) {
      const expired = backupPath(name);
      await rm(expired);
      await rm(expired + '.files', { recursive: true, force: true });
    }
    lastPruned = key;
  }

  async function attachment(filename, livePath) {
    const files = backupPath(filename) + '.files';
    const stat = await inspect(files);
    if (!stat) return livePath; // Also accept a workspace JSON copied here with its uploads still on disk.
    if (!stat.isDirectory()) throw missing();
    return path.join(files, path.basename(livePath));
  }

  return { ensureDaily, snapshot, list, read, attachment };
}
