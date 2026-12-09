import express from 'express';
import multer from 'multer';
import { createHash, randomUUID } from 'node:crypto';
import { analyzeNote } from './public/js/note-model.js';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCalendar, calendarFilename } from './calendar-export.js';
import { createLocalBackups } from './local-backups.js';
import { exportSubjectMarkdown } from './subject-markdown.js';
import { sequenceTasks } from './public/js/roadmap-order.js';
import { methods, studyDate, youtubeId } from './public/js/study.js';
import { capturedUrl, fileKind, maxTagLength, normalizeTag, readingStatuses } from './public/js/knowledge.js';
import { addDays, calculateNextOccurrence, dayOfWeek, frequencies } from './public/js/planner.js';
import { deriveTemplateFromSubject, isValidStartHour, starterTemplates } from './public/js/execution-model.js';
import {
  fontFamilies, isDarkThemePreset, isPresetCover, isUploadedCover,
  presetForLegacyTheme, themeModeForPreset, themePresets,
} from './public/js/theme-xp-model.js';
import {
  defaultStudyGoals, gradeReviewItem, isoWeekKey, isoWeekRange,
  maxReviewStage, reviewRefTypes, reviewResults, shiftIsoWeek,
} from './public/js/retention.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(root, process.env.STUDY_DESK_DATA_DIR || 'data');
const uploadDir = path.join(dataDir, 'uploads');
const workspaceFile = path.join(dataDir, 'workspace.json');
const maxFileSize = 25 * 1024 * 1024;
const maxBackupFiles = 96 * 1024 * 1024;
const trashRetentionDays = 30;
const trashRetentionMs = trashRetentionDays * 24 * 60 * 60 * 1000;
const trashItemTypes = ['subject', 'task', 'link', 'file', 'inbox'];
const version = 1;
const statuses = ['Not Started', 'In Progress', 'Needs Review', 'Done'];
const priorities = ['Low', 'Medium', 'High'];
const colors = ['sage', 'lavender', 'peach', 'sky', 'rose', 'gray'];
const languages = ['en', 'vi'];
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
const storagePattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const defaultAmbientVolumes = () => ({ brownNoise: 0, rain: 0, whiteNoise: 0 });
const defaultSettings = () => ({
  theme: 'light',
  themePreset: 'warm-paper',
  fontFamily: 'sans',
  language: 'en',
  backupRetentionDays: 7,
  sidebarCollapsed: false,
  dailyCapacityMinutes: 240,
  ambientVolumes: defaultAmbientVolumes(),
  studyGoals: defaultStudyGoals(),
});

function defaultFocus() {
  const playlist = [
    ['study', 'Study with me · 25 / 5', '-oShaeKfGjE'],
    ['rain', 'Rain on the window', '9JTkOfnx3PI'],
  ].map(([id, title, video]) => ({ id, title, url: 'https://www.youtube.com/watch?v=' + video }));
  const quotes = [
    'Start with the smallest useful step.',
    'Recall it before you reread it.',
    'Give one task your whole attention.',
    'Take a break while you still have energy.',
    'Try the problem before checking the solution.',
    'One focused page is enough to begin.',
    'Write down the question you cannot answer yet.',
    'Return to the difficult parts tomorrow.',
    'Practice at the pace that lets you notice mistakes.',
    'End by writing down where to start next time.',
  ].map((text, i) => ({ id: 'starter-' + (i + 1), text, author: '' }));
  return { playlist, quotes, loop: false, muted: false, volume: 45 };
}

class RequestError extends Error {
  constructor(status, message, reason) {
    super(message);
    this.status = status;
    if (reason) this.reason = reason;
  }
}

function invalid(message) {
  throw new RequestError(400, message);
}

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Expected an object.');
  return value;
}

function string(value, label, max, required = false) {
  if (value == null && required) invalid(label + ' is required.');
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > max) invalid(label + ' must be text up to ' + max + ' characters.');
  if (required && !value.trim()) invalid(label + ' is required.');
  return value;
}

function choice(value, options, label) {
  if (!options.includes(value)) invalid('Invalid ' + label + '.');
  return value;
}

function identifier(value, label) {
  if (typeof value !== 'string' || !idPattern.test(value)) invalid('Invalid ' + label + '.');
  return value;
}

function calendarDate(value, label) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid('Invalid ' + label + '.');
  const parsed = new Date(value);
  if (Number.isNaN(+parsed) || parsed.toISOString().slice(0, 10) !== value) invalid('Invalid ' + label + '.');
  return value;
}

function timestamp(value) {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) invalid('Invalid creation date.');
  return new Date(value).toISOString();
}

function coverImageField(value, { allowUploaded = false, currentCover = null } = {}) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') invalid('Invalid subject cover.');
  if (isPresetCover(value)) return value;
  if (isUploadedCover(value) && (allowUploaded || value === currentCover)) return value;
  invalid('Invalid subject cover.');
}

function subjectFields(data, _workspace, options = {}) {
  return {
    name: string(data.name, 'Name', 100, true).trim(),
    icon: string(data.icon ?? 'book-open', 'Icon', 32).trim() || 'book-open',
    color: choice(data.color ?? 'sage', colors, 'subject color'),
    description: string(data.description, 'Description', 400).trim(),
    notes: string(data.notes, 'Notes', 100000),
    coverImage: coverImageField(data.coverImage, options),
    ...(data.flashcardStats === undefined ? {} : { flashcardStats: flashcardStatsFields(data.flashcardStats) }),
  };
}

function flashcardStatsFields(input) {
  const stats = {};
  for (const [id, entry] of Object.entries(object(input))) {
    if (!/^[a-f0-9]{64}$/.test(id)) invalid('Invalid flashcard ID.');
    const item = object(entry);
    stats[id] = {
      lastResult: choice(item.lastResult, ['again', 'good'], 'recall result'),
      streak: wholeNumber(item.streak, 0, Number.MAX_SAFE_INTEGER, 'Recall streak'),
      reviewedAt: timestamp(item.reviewedAt),
    };
  }
  return stats;
}

function subtaskItemFields(data) {
  const item = object(data);
  const done = item.done ?? false;
  if (typeof done !== 'boolean') invalid('Subtask completion must be true or false.');
  return {
    title: string(item.title, 'Subtask title', 160, true).trim(),
    done,
  };
}

function subtasksFields(value = []) {
  if (!Array.isArray(value)) invalid('Subtasks must be a list.');
  if (value.length > 100) invalid('A task can have up to 100 subtasks.');
  const ids = new Set();
  return value.map(entry => {
    const item = object(entry);
    const id = item.id == null ? randomUUID() : identifier(item.id, 'subtask ID');
    if (ids.has(id)) invalid('Duplicate subtask ID.');
    ids.add(id);
    return { id, ...subtaskItemFields(item) };
  });
}

function recurrenceFields(value = null, fallbackDate = '') {
  if (value == null || value === '') return null;
  const item = object(value);
  if (typeof item.enabled !== 'boolean') invalid('Recurrence enabled must be true or false.');
  if (!item.enabled && item.frequency == null) return null;
  const frequency = choice(item.frequency, frequencies, 'recurrence frequency');
  const result = { enabled: item.enabled, frequency };
  if (frequency === 'weekly' || item.daysOfWeek !== undefined) {
    if (item.daysOfWeek === undefined) {
      result.daysOfWeek = [dayOfWeek(fallbackDate || studyDate())];
    } else {
      if (!Array.isArray(item.daysOfWeek) || item.daysOfWeek.some(day => !Number.isSafeInteger(day) || day < 0 || day > 6)) {
        invalid('Days of week must be whole numbers from 0 to 6.');
      }
      const days = [...new Set(item.daysOfWeek)].sort((a, b) => a - b);
      if (item.enabled && frequency === 'weekly' && !days.length) {
        invalid('Choose at least one day of the week for weekly recurrence.');
      }
      result.daysOfWeek = days;
    }
  }
  if (item.lastCompletedDate != null && item.lastCompletedDate !== '') {
    result.lastCompletedDate = calendarDate(item.lastCompletedDate, 'last completed date');
  }
  return result;
}

function timeBlockFields(input, workspace, { strict = true } = {}) {
  const item = object(input);
  let taskId = item.taskId == null || item.taskId === '' ? null : identifier(item.taskId, 'task ID');
  const linkedTask = taskId ? workspace.tasks.find(task => task.id === taskId) : null;
  if (taskId && !linkedTask) {
    if (strict) invalid('Choose an existing task for this time block.');
    taskId = null;
  }
  let subjectId = item.subjectId == null || item.subjectId === ''
    ? (linkedTask?.subjectId ?? null)
    : identifier(item.subjectId, 'subject ID');
  if (subjectId && !workspace.subjects.some(subject => subject.id === subjectId)) {
    if (strict) invalid('Choose an existing subject for this time block.');
    subjectId = null;
  }
  const rawTitle = (item.title == null || (typeof item.title === 'string' && !item.title.trim())) && linkedTask
    ? linkedTask.title
    : item.title;
  const title = string(rawTitle, 'Time block title', 160, true).trim();
  if (!isValidStartHour(item.startHour)) {
    invalid('Start hour must be between 0 and 23.5 in 30-minute increments.');
  }
  const durationMinutes = wholeNumber(item.durationMinutes, 5, 1440, 'Duration minutes');
  if (item.startHour * 60 + durationMinutes > 24 * 60) {
    invalid('Time block cannot extend past 24:00.');
  }
  return {
    taskId,
    title,
    subjectId,
    startHour: item.startHour,
    durationMinutes,
  };
}

function timeBlocksListFields(value = [], workspace, { strict = true } = {}) {
  if (!Array.isArray(value)) invalid('Time blocks must be a list.');
  if (value.length > 100) invalid('A daily plan can have up to 100 time blocks.');
  const ids = new Set();
  return value.map(entry => {
    const item = object(entry);
    const id = item.id == null ? randomUUID() : identifier(item.id, 'time block ID');
    if (ids.has(id)) invalid('Duplicate time block ID.');
    ids.add(id);
    return { id, ...timeBlockFields(item, workspace, { strict }) };
  }).sort((a, b) => a.startHour - b.startHour);
}

function dailyPlanFields(data, workspace, existing = { topThreeTaskIds: [], timeBlocks: [] }) {
  const input = object(data);
  if (input.topThreeTaskIds === undefined && input.timeBlocks === undefined) {
    invalid('Top priorities or time blocks are required.');
  }
  const topThreeTaskIds = input.topThreeTaskIds === undefined ? (existing.topThreeTaskIds ?? []) : input.topThreeTaskIds;
  if (!Array.isArray(topThreeTaskIds)) invalid('Top priorities must be a list of task IDs.');
  if (topThreeTaskIds.length > 3) invalid('Choose up to 3 top priorities per day.');
  const validIds = new Set(workspace.tasks.map(task => task.id));
  const seen = new Set();
  for (const id of topThreeTaskIds) {
    identifier(id, 'priority task ID');
    if (!validIds.has(id)) invalid('One of the selected tasks no longer exists.');
    if (seen.has(id)) invalid('A task can be pinned only once per day.');
    seen.add(id);
  }
  const timeBlocks = input.timeBlocks === undefined
    ? timeBlocksListFields(existing.timeBlocks ?? [], workspace, { strict: false })
    : timeBlocksListFields(input.timeBlocks, workspace, { strict: true });
  return { topThreeTaskIds: [...seen], timeBlocks };
}

function dailyPlansMapFields(input = {}, workspace) {
  const source = object(input);
  const validIds = new Set(workspace.tasks.map(task => task.id));
  const plans = {};
  for (const [key, value] of Object.entries(source)) {
    const date = calendarDate(key, 'daily plan date');
    if (!date) invalid('Invalid daily plan date.');
    const plan = object(value);
    const rawTopThree = plan.topThreeTaskIds ?? [];
    if (!Array.isArray(rawTopThree)) invalid('Top priorities must be a list of task IDs.');
    const seen = new Set();
    for (const id of rawTopThree) {
      identifier(id, 'priority task ID');
      if (validIds.has(id) && !seen.has(id) && seen.size < 3) seen.add(id);
    }
    const timeBlocks = timeBlocksListFields(plan.timeBlocks ?? [], workspace, { strict: false });
    plans[date] = { topThreeTaskIds: [...seen], timeBlocks };
  }
  return plans;
}

function pruneDailyPlans(draft, taskIds) {
  const subjectIds = new Set(draft.subjects.map(subject => subject.id));
  for (const plan of Object.values(draft.dailyPlans ?? {})) {
    if (Array.isArray(plan?.topThreeTaskIds)) {
      plan.topThreeTaskIds = plan.topThreeTaskIds.filter(taskId => taskIds.has(taskId));
    }
    if (Array.isArray(plan?.timeBlocks)) {
      plan.timeBlocks = plan.timeBlocks
        .filter(block => !block.taskId || taskIds.has(block.taskId))
        .map(block => ({
          ...block,
          subjectId: block.subjectId && subjectIds.has(block.subjectId) ? block.subjectId : null,
        }));
    } else if (plan && typeof plan === 'object') {
      plan.timeBlocks = [];
    }
  }
}

function milestoneFields(data, workspace, { strict = true } = {}) {
  const item = object(data);
  const title = string(item.title, 'Milestone title', 160, true).trim();
  const targetDate = calendarDate(item.targetDate, 'target date');
  if (!targetDate) invalid('Choose a target date.');
  let subjectId = item.subjectId == null || item.subjectId === '' ? null : identifier(item.subjectId, 'subject');
  const linkedSubject = subjectId ? workspace.subjects.find(subject => subject.id === subjectId) : null;
  if (subjectId && !linkedSubject) {
    if (strict) invalid('Choose an existing subject.');
    subjectId = null;
  }
  const color = choice(item.color ?? linkedSubject?.color ?? 'sage', colors, 'milestone color');
  return { title, targetDate, subjectId, color };
}

function templateTaskFields(data) {
  const item = object(data);
  const estimatedMinutes = item.estimatedMinutes === '' || item.estimatedMinutes == null
    ? null
    : wholeNumber(item.estimatedMinutes, 0, 100000, 'Estimated minutes');
  return {
    title: string(item.title, 'Template task title', 160, true).trim(),
    priority: choice(item.priority ?? 'Medium', priorities, 'task priority'),
    estimatedMinutes,
    offsetDaysFromStart: wholeNumber(item.offsetDaysFromStart ?? 0, 0, 3650, 'Offset days from start'),
  };
}

function templateFields(data) {
  const item = object(data);
  const rawTasks = item.defaultTasks ?? [];
  if (!Array.isArray(rawTasks)) invalid('Template default tasks must be a list.');
  if (rawTasks.length > 100) invalid('A template can have up to 100 default tasks.');
  return {
    name: string(item.name, 'Template name', 100, true).trim(),
    icon: string(item.icon ?? 'book-open', 'Icon', 32).trim() || 'book-open',
    defaultNotes: string(item.defaultNotes ?? '', 'Default notes', 100000),
    defaultTasks: rawTasks.map(templateTaskFields),
  };
}

function applyTaskRollover(task, completedDateInput) {
  const completedDate = completedDateInput ? calendarDate(completedDateInput, 'completion date') : studyDate();
  if (!completedDate) invalid('Invalid completion date.');
  const next = calculateNextOccurrence(task, completedDate);
  task.startDate = next.startDate;
  task.deadline = next.deadline;
  task.status = 'Not Started';
  task.subtasks = (task.subtasks || []).map(subtask => ({ ...subtask, done: false }));
  task.recurrence = { ...task.recurrence, lastCompletedDate: next.lastCompletedDate };
  return next.deadline;
}

function taskFields(data, workspace) {
  const subjectId = identifier(data.subjectId, 'subject');
  if (!workspace.subjects.some(subject => subject.id === subjectId)) invalid('Choose an existing subject.');
  const startDate = calendarDate(data.startDate, 'start date');
  const deadline = calendarDate(data.deadline, 'deadline');
  if (startDate && deadline && deadline < startDate) invalid('The deadline must be on or after the start date.');
  const estimatedMinutes = data.estimatedMinutes === '' || data.estimatedMinutes == null ? null : data.estimatedMinutes;
  if (estimatedMinutes !== null && (!Number.isSafeInteger(estimatedMinutes) || estimatedMinutes < 0)) {
    invalid('Estimated minutes must be a non-negative whole number.');
  }
  return {
    subjectId,
    title: string(data.title, 'Title', 160, true).trim(),
    status: choice(data.status ?? 'Not Started', statuses, 'task status'),
    priority: choice(data.priority ?? 'Medium', priorities, 'task priority'),
    startDate,
    deadline,
    estimatedMinutes,
    notes: string(data.notes, 'Notes', 100000),
    tags: tagFields(data.tags),
    subtasks: subtasksFields(data.subtasks),
    recurrence: recurrenceFields(data.recurrence, deadline || startDate),
  };
}

function tagFields(value = []) {
  if (!Array.isArray(value) || value.some(tag => typeof tag !== 'string')) invalid('Tags must be a list of text values.');
  const tags = [...new Set(value.map(normalizeTag).filter(Boolean))];
  if (tags.length > 30 || tags.some(tag => tag.length > maxTagLength || /[\u0000-\u001f\u007f]/.test(tag))) {
    invalid('Use up to 30 tags with at most ' + maxTagLength + ' characters each.');
  }
  return tags;
}

function linkUrl(value) {
  const input = string(value, 'URL', 2048, true).trim();
  let url;
  try {
    url = new URL(input);
  } catch {
    invalid('Enter a valid web URL.');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    invalid('Enter an HTTP or HTTPS URL without sign-in information.');
  }
  if (url.href.length > 2048) invalid('The web URL is too long.');
  return url.href;
}

function inboxFields(data, type) {
  const content = string(data.content, 'Content', 100000).trim();
  if (type === 'file') return { type, content };
  const url = type === 'link' ? linkUrl(data.url || capturedUrl(content)) : '';
  if (!content && !url) invalid('Enter a note or paste a URL.');
  return url ? { type, content: content || url, url } : { type, content };
}

function resourceFields(data, workspace, type) {
  const taskId = data.taskId == null || data.taskId === '' ? null : identifier(data.taskId, 'task');
  const task = taskId && workspace.tasks.find(item => item.id === taskId);
  if (taskId && !task) invalid('Choose an existing task.');
  const subjectId = identifier(data.subjectId ?? task?.subjectId, 'subject');
  if (!workspace.subjects.some(subject => subject.id === subjectId)) invalid('Choose an existing subject.');
  if (task && task.subjectId !== subjectId) invalid('The selected task belongs to a different subject.');
  const fields = {
    type,
    subjectId,
    taskId,
    title: string(data.title, 'Title', 255, true).trim(),
    category: string(data.category, 'Category', 60).trim(),
    tags: tagFields(data.tags),
    readingStatus: choice(data.readingStatus ?? readingStatuses[0], readingStatuses, 'reading status'),
  };
  if (type === 'link') fields.url = linkUrl(data.url);
  return fields;
}

function ambientVolumesFields(value) {
  if (value == null) return defaultAmbientVolumes();
  const input = object(value);
  return {
    brownNoise: wholeNumber(input.brownNoise ?? 0, 0, 100, 'Brown noise volume'),
    rain: wholeNumber(input.rain ?? 0, 0, 100, 'Rain volume'),
    whiteNoise: wholeNumber(input.whiteNoise ?? 0, 0, 100, 'White noise volume'),
  };
}

function studyGoalsFields(value) {
  if (value == null) return defaultStudyGoals();
  const input = object(value);
  return {
    dailyMinutes: wholeNumber(input.dailyMinutes ?? 120, 1, 1440, 'Daily study goal minutes'),
    weeklyMinutes: wholeNumber(input.weeklyMinutes ?? 720, 1, 10080, 'Weekly study goal minutes'),
  };
}

function settingsFields(data) {
  if (typeof data.sidebarCollapsed !== 'boolean') invalid('Sidebar collapsed must be true or false.');
  const dailyCapacityMinutes = wholeNumber(data.dailyCapacityMinutes ?? 240, 1, 1440, 'Daily capacity minutes');
  const theme = choice(data.theme ?? themeModeForPreset(data.themePreset ?? 'warm-paper'), ['light', 'dark'], 'theme');
  const themePreset = choice(data.themePreset ?? presetForLegacyTheme(theme), themePresets, 'theme preset');
  const fontFamily = choice(data.fontFamily ?? 'sans', fontFamilies, 'font family');
  const language = choice(data.language ?? 'en', languages, 'language');
  return {
    theme,
    themePreset,
    fontFamily,
    language,
    backupRetentionDays: wholeNumber(data.backupRetentionDays ?? 7, 1, Number.MAX_SAFE_INTEGER, 'Daily backups to keep'),
    sidebarCollapsed: data.sidebarCollapsed,
    dailyCapacityMinutes,
    ambientVolumes: ambientVolumesFields(data.ambientVolumes),
    studyGoals: studyGoalsFields(data.studyGoals),
  };
}

function reviewHistoryFields(value = []) {
  if (!Array.isArray(value)) invalid('Review history must be a list.');
  if (value.length > 500) invalid('Review history exceeds maximum length.');
  return value.map(entry => {
    const item = object(entry);
    const date = calendarDate(item.date, 'review history date');
    if (!date) invalid('Invalid review history date.');
    return { date, result: choice(item.result, reviewResults, 'review result') };
  });
}

function reviewQueueFields(data, workspace, { strictRef = true } = {}) {
  const item = object(data);
  const subjectId = identifier(item.subjectId, 'subject');
  if (!workspace.subjects.some(subject => subject.id === subjectId)) invalid('Choose an existing subject.');
  const refType = choice(item.refType ?? 'custom', reviewRefTypes, 'review source type');
  let refId;
  if (refType === 'note') {
    refId = item.refId == null || item.refId === '' ? subjectId : identifier(item.refId, 'reference ID');
    if (strictRef && refId !== subjectId) invalid('Note reference must match its subject.');
  } else if (refType === 'file' || refType === 'link') {
    if (item.refId != null && item.refId !== '') {
      refId = identifier(item.refId, 'material reference ID');
      if (strictRef) {
        const resource = workspace.resources.find(res => res.id === refId);
        if (!resource || resource.subjectId !== subjectId || resource.type !== refType) {
          invalid('Choose an existing study material that belongs to this subject.');
        }
      }
    }
  } else if (item.refId != null && item.refId !== '') {
    refId = identifier(item.refId, 'reference ID');
  }
  const stage = wholeNumber(item.stage ?? 0, 0, maxReviewStage, 'Review stage');
  const nextReviewDate = item.nextReviewDate == null || item.nextReviewDate === ''
    ? studyDate()
    : calendarDate(item.nextReviewDate, 'next review date');
  if (!nextReviewDate) invalid('Invalid next review date.');
  const result = {
    title: string(item.title, 'Review title', 200, true).trim(),
    subjectId,
    refType,
    stage,
    nextReviewDate,
    history: reviewHistoryFields(item.history ?? []),
  };
  if (refId !== undefined) result.refId = refId;
  if (item.lastReviewedAt != null && item.lastReviewedAt !== '') {
    result.lastReviewedAt = timestamp(item.lastReviewedAt);
  }
  return result;
}

function weeklyReviewFields(data, weekKeyOverride) {
  const item = object(data);
  const weekKey = weekKeyOverride ?? item.weekKey;
  if (!isoWeekRange(weekKey)) invalid('Invalid ISO week key (expected YYYY-Www).');
  return {
    weekKey,
    wins: string(item.wins ?? '', 'Biggest wins', 10000),
    blockers: string(item.blockers ?? '', 'What slowed me down', 10000),
    nextWeekFocus: string(item.nextWeekFocus ?? '', 'Main focus for next week', 10000),
    updatedAt: item.updatedAt ? timestamp(item.updatedAt) : new Date().toISOString(),
  };
}

function wholeNumber(value, min, max, label) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    invalid(label + ' must be a whole number between ' + min + ' and ' + max + '.');
  }
  return value;
}

function focusPreferences(data) {
  if (typeof data.loop !== 'boolean' || typeof data.muted !== 'boolean') invalid('Invalid playback settings.');
  return { loop: data.loop, muted: data.muted, volume: wholeNumber(data.volume, 0, 100, 'Volume') };
}

function videoFields(data) {
  const title = string(data.title, 'Title', 160, true).trim();
  const video = youtubeId(string(data.url, 'YouTube URL', 2048, true));
  if (!video) invalid('Enter a YouTube URL for an individual video.');
  return { title, url: 'https://www.youtube.com/watch?v=' + video };
}

function quoteFields(data) {
  return { text: string(data.text, 'Quote', 400, true).trim(), author: string(data.author, 'Author', 100).trim() };
}

function parkingLotFields(data) {
  const item = object(data);
  const resolved = item.resolved ?? false;
  if (typeof resolved !== 'boolean') invalid('Parking lot resolved status must be true or false.');
  return {
    text: string(item.text, 'Thought', 280, true).trim(),
    resolved,
  };
}

function sessionSummaryField(value) {
  return string(value ?? '', 'Session summary', 280).trim();
}

function focusRatingField(value) {
  if (value == null || value === '') return null;
  return wholeNumber(value, 1, 5, 'Focus rating');
}

function sessionFields(data) {
  const date = calendarDate(data.date, 'study date');
  if (!date) invalid('Choose a study date.');
  return {
    date,
    durationMinutes: wholeNumber(data.durationMinutes, 1, Number.MAX_SAFE_INTEGER, 'Study minutes'),
    subjectId: identifier(data.subjectId, 'subject'),
    taskId: data.taskId == null || data.taskId === '' ? null : identifier(data.taskId, 'task'),
    method: choice(data.method, [...Object.keys(methods), 'manual'], 'study method'),
    timestamp: timestamp(data.timestamp),
    summary: sessionSummaryField(data.summary),
    focusRating: focusRatingField(data.focusRating),
  };
}

function fileName(value) {
  const name = path.win32.basename(string(value, 'File name', 512, true)).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!name || name === '.' || name === '..') invalid('Invalid file name.');
  return name.slice(0, 255).toWellFormed();
}

function emptyWorkspace() {
  return {
    version, workspaceId: randomUUID(), subjects: [], tasks: [], resources: [], inbox: [], trash: [],
    dailyPlans: {}, milestones: [], templates: starterTemplates(), parkingLot: [], reviewQueue: [], weeklyReviews: [],
    settings: defaultSettings(), roadmapOrder: [], focus: defaultFocus(), studySessions: [], retiredStudyTargets: [],
  };
}

function starterWorkspace(sample = false) {
  const now = new Date();
  const date = offset => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map(part => String(part).padStart(2, '0')).join('-');
  };
  const createdAt = sample ? new Date(date(-30) + 'T09:00:00').toISOString() : now.toISOString();
  const subjects = [
    ['Data Structures', 'code-xml', 'sage', 'Algorithms, problem solving, and core computer science concepts.'],
    ['Design Theory', 'palette', 'lavender', 'Visual principles, typography, and the process behind good design.'],
    ['Academic Writing', 'notebook-pen', 'peach', 'Research, outlining, and writing with clarity and purpose.'],
  ].map(([name, icon, color, description]) => ({
    id: randomUUID(), name, icon, color, description, notes: '', coverImage: null, createdAt,
  }));
  const makeSubtasks = items => items.map(([title, done]) => ({ id: randomUUID(), title, done }));
  const tasks = [
    [0, 'Review binary search trees', 'In Progress', 'High', 0, 1, 90,
      [['Review insertion and deletion cases', true], ['Trace in-order & level-order traversal', true], ['Solve 3 balanced BST exercises', false]], null],
    [1, 'Create a typography moodboard', 'Not Started', 'Medium', 0, 2, 120,
      [['Collect serif and sans-serif pairings', true], ['Test heading hierarchy scales', false], ['Annotate contrast & readability notes', false], ['Export comparison board', false]], null],
    [2, 'Draft research paper outline', 'In Progress', 'High', 1, 3, 180,
      [['Finalize thesis statement', true], ['Map three supporting arguments', false], ['Slot primary citations per section', false]], null],
    [0, 'Practice graph traversal problems', 'Not Started', 'Medium', 3, 5, 120,
      [['Sketch adjacency list representation', false], ['Implement BFS shortest-path trace', false], ['Compare DFS cycle detection', false]], null],
    [0, 'Review arrays and linked lists', 'Done', 'Medium', -7, -4, 45, [], null],
    [0, 'Complete sorting exercises', 'Done', 'Low', -5, -2, 30, [], null],
    [1, 'Collect references for color study', 'Not Started', 'Low', 2, 2, 110, [], null],
    [1, 'Review basic composition', 'Done', 'Medium', -4, -1, 30, [], null],
    [2, 'Gather sources for literature review', 'Not Started', 'Medium', 2, 2, 60, [], null],
    [2, 'Read the assignment brief', 'Done', 'Low', -6, -3, 20, [], null],
    [0, 'Daily algorithm warm-up & recall', 'Not Started', 'Medium', 0, 0, 45,
      [['Review 10 spaced-repetition cards', false], ['Solve one warm-up prompt', false]],
      { enabled: true, frequency: 'weekdays' }],
    [2, 'Weekly source log & writing reflection', 'Not Started', 'Medium', 1, 1, 65,
      [['Summarize new articles read', false], ['Update bibliography tags', false]],
      { enabled: true, frequency: 'weekly', daysOfWeek: [dayOfWeek(date(1))] }],
  ].map(([subject, title, status, priority, startOffset, endOffset, estimatedMinutes, subtasks, recurrence]) => ({
    id: randomUUID(), subjectId: subjects[subject].id, title, status, priority,
    startDate: sample || recurrence ? date(startOffset) : '', deadline: date(endOffset), estimatedMinutes, notes: '', createdAt,
    tags: sample ? [['exam'], ['reference'], ['writing']][subject] : [],
    subtasks: makeSubtasks(subtasks),
    recurrence,
  }));
  const result = { ...emptyWorkspace(), subjects, tasks };
  if (sample) {
    result.dailyPlans = {
      [date(0)]: {
        topThreeTaskIds: [tasks[0].id, tasks[10].id, tasks[1].id],
        timeBlocks: [
          { id: randomUUID(), taskId: tasks[0].id, title: tasks[0].title, subjectId: tasks[0].subjectId, startHour: 9, durationMinutes: 90 },
          { id: randomUUID(), taskId: tasks[10].id, title: tasks[10].title, subjectId: tasks[10].subjectId, startHour: 11, durationMinutes: 45 },
        ],
      },
    };
    result.milestones = [
      { id: randomUUID(), title: 'Data Structures Midterm Exam', targetDate: date(14), subjectId: subjects[0].id, color: 'sage' },
      { id: randomUUID(), title: 'Research Paper Final Submission', targetDate: date(21), subjectId: subjects[2].id, color: 'peach' },
    ];
    const readings = [
      ['Binary search tree visualizer', 'https://visualgo.net/en/bst', 'Practice', 'Trace a search before checking the animation.'],
      ['Typography guide', 'https://fonts.google.com/knowledge', 'Reference', 'Compare two typefaces at body and heading sizes.'],
      ['Writing a research paper', 'https://owl.purdue.edu/owl/general_writing/common_writing_assignments/research_papers/', 'Reading', 'Draft a research question and a working outline.'],
    ];
    result.resources = readings.map(([title, url, category, notes], index) => {
      subjects[index].notes = notes;
      tasks[index].notes = notes;
      return newRecord({ subjectId: subjects[index].id, taskId: tasks[index].id, type: 'link', title, url, category,
        tags: index === 0 ? ['exam', 'reference'] : ['reference'], readingStatus: readingStatuses[index] });
    });
    result.inbox = [
      newRecord({ type: 'note', content: 'Summarize the mistakes from the last practice quiz.' }),
      newRecord({ type: 'link', content: 'OpenStax writing guide', url: 'https://openstax.org/details/books/writing-guide' }),
    ];
    const currentWeekRange = isoWeekRange(isoWeekKey(date(0)));
    result.studySessions = Array.from({ length: 30 }, (_, index) => {
      const day = date(index - 29);
      const inCurrentWeek = day >= currentWeekRange.startDate && day <= currentWeekRange.endDate;
      // Keep the 3rd subject neglected during the current week so Weekly Review highlights it immediately.
      const subject = inCurrentWeek ? subjects[index % 2] : subjects[index % subjects.length];
      const task = tasks.find(item => item.subjectId === subject.id && item.startDate <= day && day <= item.deadline);
      const completed = new Date(day + 'T00:00:00');
      completed.setHours([9, 14, 18, 11, 16][index % 5], 10 + index % 35);
      const sampleNotes = {
        29: ['Completed balanced BST deletion trace and 2 practice exercises.', 5],
        28: ['Collected 6 serif/sans-serif font pairings for typography board.', 4],
        27: ['Reviewed AVL rotations and complexity proofs.', 5],
        26: ['Studied grid hierarchy and visual contrast principles.', 4],
        25: ['Worked through graph BFS/DFS worksheet.', 4],
        24: ['Annotated literature review source quotes.', 3],
        23: ['Drafted research outline thesis and topic sentences.', 4],
      };
      const [summary, focusRating] = sampleNotes[index] ?? ['', index >= 16 ? [4, 5, 3, 4][index % 4] : null];
      const duration = index === 29 ? 75 : [25, 52, 45, 50, 90, 35][index % 6];
      return {
        id: randomUUID(), subjectId: subject.id, taskId: task?.id ?? null, date: day,
        timestamp: new Date(Math.min(now.getTime(), completed.getTime())).toISOString(),
        method: ['pomodoro', '52-17', 'manual'][index % 3], durationMinutes: duration,
        summary, focusRating,
      };
    });
    result.reviewQueue = [
      {
        id: randomUUID(),
        title: 'Data Structures · Subject notes (BST & Graph trace)',
        subjectId: subjects[0].id,
        refType: 'note',
        refId: subjects[0].id,
        stage: 0,
        nextReviewDate: date(-1),
        history: [],
      },
      {
        id: randomUUID(),
        title: result.resources[0].title,
        subjectId: subjects[0].id,
        refType: 'link',
        refId: result.resources[0].id,
        stage: 1,
        nextReviewDate: date(0),
        lastReviewedAt: new Date(date(-3) + 'T10:30:00').toISOString(),
        history: [{ date: date(-3), result: 'good' }],
      },
      {
        id: randomUUID(),
        title: 'Explain time complexity of red-black tree balancing',
        subjectId: subjects[0].id,
        refType: 'custom',
        stage: 0,
        nextReviewDate: date(0),
        history: [],
      },
      {
        id: randomUUID(),
        title: result.resources[1].title,
        subjectId: subjects[1].id,
        refType: 'link',
        refId: result.resources[1].id,
        stage: 2,
        nextReviewDate: date(3),
        lastReviewedAt: new Date(date(-4) + 'T15:00:00').toISOString(),
        history: [{ date: date(-7), result: 'good' }, { date: date(-4), result: 'good' }],
      },
      {
        id: randomUUID(),
        title: 'Contrast ratios & typographic scale hierarchy',
        subjectId: subjects[1].id,
        refType: 'custom',
        stage: 3,
        nextReviewDate: date(8),
        lastReviewedAt: new Date(date(-6) + 'T11:15:00').toISOString(),
        history: [{ date: date(-16), result: 'good' }, { date: date(-13), result: 'good' }, { date: date(-6), result: 'good' }],
      },
    ];
    const prevWeekKey = shiftIsoWeek(isoWeekKey(date(0)), -1);
    result.weeklyReviews = [
      {
        weekKey: prevWeekKey,
        wins: 'Finished sorting exercises ahead of schedule and maintained a steady 52/17 study rhythm.',
        blockers: 'Spent extra time re-reading notes instead of practicing active recall early in the week.',
        nextWeekFocus: 'Prioritize Academic Writing outline and stay on top of spaced repetition reviews.',
        updatedAt: new Date(date(-2) + 'T19:00:00').toISOString(),
      },
    ];
  }
  return result;
}

async function writeWorkspace(workspace) {
  const temporaryFile = path.join(dataDir, '.' + randomUUID() + '.tmp');
  try {
    const handle = await open(temporaryFile, 'wx', 0o600);
    try {
      await handle.writeFile(JSON.stringify(workspace, null, 2) + '\n', 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporaryFile, workspaceFile);
  } finally {
    await removeFile(temporaryFile);
  }
}

async function removeFile(file) {
  try {
    await rm(file, { force: true });
  } catch (error) {
    console.error('Could not remove local file:', file, error.message);
  }
}

async function syncFile(file) {
  const handle = await open(file, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

await mkdir(uploadDir, { recursive: true });
const backups = createLocalBackups(dataDir, state => storedFiles(state).map(file => uploadPath(file.storageName)));
let workspace;
try {
  workspace = JSON.parse(await readFile(workspaceFile, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  workspace = starterWorkspace();
  await writeWorkspace(workspace);
}
await backups.ensureDaily(wholeNumber(workspace.settings?.backupRetentionDays ?? 7, 1, Number.MAX_SAFE_INTEGER, 'Daily backups to keep'));
const needsAmbientMigration = !workspace.settings?.ambientVolumes ||
  typeof workspace.settings.ambientVolumes !== 'object' ||
  ['brownNoise', 'rain', 'whiteNoise'].some(key => workspace.settings.ambientVolumes[key] == null);
const needsGoalsMigration = !workspace.settings?.studyGoals ||
  typeof workspace.settings.studyGoals !== 'object' ||
  ['dailyMinutes', 'weeklyMinutes'].some(key => workspace.settings.studyGoals[key] == null);
const needsDailyPlansMigration = workspace.dailyPlans == null ||
  typeof workspace.dailyPlans !== 'object' ||
  Array.isArray(workspace.dailyPlans) ||
  Object.values(workspace.dailyPlans).some(plan =>
    !plan || typeof plan !== 'object' || !Array.isArray(plan.topThreeTaskIds) || !Array.isArray(plan.timeBlocks));
const needsThemeAppearanceMigration = !themePresets.includes(workspace.settings?.themePreset) ||
  !fontFamilies.includes(workspace.settings?.fontFamily) ||
  !languages.includes(workspace.settings?.language);
const needsSubjectCoverMigration = (workspace.subjects ?? []).some(item => item.coverImage === undefined);
if (!workspace.workspaceId || workspace.roadmapOrder == null || workspace.focus == null || workspace.studySessions == null ||
  workspace.inbox == null || !Array.isArray(workspace.trash) || needsDailyPlansMigration || !Array.isArray(workspace.milestones) || !Array.isArray(workspace.templates) ||
  !Array.isArray(workspace.parkingLot) || !Array.isArray(workspace.reviewQueue) || !Array.isArray(workspace.weeklyReviews) ||
  workspace.settings?.backupRetentionDays == null || workspace.settings.dailyCapacityMinutes == null ||
  needsAmbientMigration || needsGoalsMigration || needsThemeAppearanceMigration || needsSubjectCoverMigration ||
  [...workspace.tasks, ...workspace.resources].some(item => item.tags == null) ||
  workspace.tasks.some(item => !Array.isArray(item.subtasks) || item.recurrence === undefined) ||
  workspace.resources.some(item => item.readingStatus == null) ||
  workspace.studySessions.some(item => item.summary === undefined || item.focusRating === undefined)) {
  workspace.workspaceId ??= randomUUID();
  workspace.roadmapOrder ??= [];
  workspace.focus ??= defaultFocus();
  workspace.studySessions ??= [];
  workspace.inbox ??= [];
  workspace.trash = Array.isArray(workspace.trash) ? workspace.trash : [];
  workspace.dailyPlans = dailyPlansMapFields(
    workspace.dailyPlans && typeof workspace.dailyPlans === 'object' && !Array.isArray(workspace.dailyPlans) ? workspace.dailyPlans : {},
    workspace,
  );
  workspace.milestones = Array.isArray(workspace.milestones)
    ? workspace.milestones.map(item => ({
        id: item.id ?? randomUUID(),
        ...milestoneFields(item, workspace, { strict: false }),
      }))
    : [];
  workspace.templates = Array.isArray(workspace.templates)
    ? workspace.templates.map(item => ({
        id: item.id ?? randomUUID(),
        ...templateFields(item),
      }))
    : starterTemplates();
  workspace.parkingLot = Array.isArray(workspace.parkingLot)
    ? workspace.parkingLot.map(item => ({
        id: item.id ?? randomUUID(),
        ...parkingLotFields(item),
        createdAt: item.createdAt ?? new Date().toISOString(),
      }))
    : [];
  workspace.reviewQueue = Array.isArray(workspace.reviewQueue)
    ? workspace.reviewQueue.map(item => ({
        id: item.id ?? randomUUID(),
        ...reviewQueueFields(item, workspace, { strictRef: false }),
      }))
    : [];
  workspace.weeklyReviews = Array.isArray(workspace.weeklyReviews)
    ? workspace.weeklyReviews.map(item => weeklyReviewFields(item))
    : [];
  const migratedPreset = themePresets.includes(workspace.settings?.themePreset)
    ? workspace.settings.themePreset
    : presetForLegacyTheme(workspace.settings?.theme);
  workspace.settings = {
    ...defaultSettings(),
    ...workspace.settings,
    theme: themeModeForPreset(migratedPreset),
    themePreset: migratedPreset,
    fontFamily: fontFamilies.includes(workspace.settings?.fontFamily) ? workspace.settings.fontFamily : 'sans',
    language: languages.includes(workspace.settings?.language) ? workspace.settings.language : 'en',
    backupRetentionDays: workspace.settings?.backupRetentionDays ?? 7,
    dailyCapacityMinutes: workspace.settings?.dailyCapacityMinutes ?? 240,
    ambientVolumes: ambientVolumesFields({
      ...defaultAmbientVolumes(),
      ...(workspace.settings?.ambientVolumes && typeof workspace.settings.ambientVolumes === 'object'
        ? workspace.settings.ambientVolumes
        : {}),
    }),
    studyGoals: studyGoalsFields({
      ...defaultStudyGoals(),
      ...(workspace.settings?.studyGoals && typeof workspace.settings.studyGoals === 'object'
        ? workspace.settings.studyGoals
        : {}),
    }),
  };
  for (const subject of workspace.subjects ?? []) {
    subject.coverImage = isPresetCover(subject.coverImage) || isUploadedCover(subject.coverImage)
      ? subject.coverImage
      : null;
  }
  for (const session of workspace.studySessions) {
    session.summary ??= '';
    session.focusRating = session.focusRating === undefined ? null : session.focusRating;
  }
  for (const item of [...workspace.tasks, ...workspace.resources]) item.tags ??= [];
  for (const task of workspace.tasks) {
    task.subtasks = Array.isArray(task.subtasks) ? subtasksFields(task.subtasks) : [];
    task.recurrence = task.recurrence ? recurrenceFields(task.recurrence, task.deadline || task.startDate) : null;
  }
  for (const item of workspace.resources) item.readingStatus ??= readingStatuses[0];
  pruneDailyPlans(workspace, new Set(workspace.tasks.map(task => task.id)));
  await writeWorkspace(workspace);
}

// Serialize reads that use file bytes and writes that change their references.
let pending = Promise.resolve();
function queue(operation) {
  const result = pending.then(operation);
  pending = result.catch(() => {});
  return result;
}

function update(operation) {
  return queue(async () => {
    const draft = structuredClone(workspace);
    const addedFiles = [];
    let result;
    try {
      result = await operation(draft, addedFiles);
      await backups.ensureDaily(workspace.settings.backupRetentionDays);
      await writeWorkspace(draft);
    } catch (error) {
      await Promise.all(addedFiles.map(removeFile));
      throw error;
    }
    const keep = new Set(storedFiles(draft).map(file => file.storageName));
    const removed = storedFiles(workspace).filter(file => !keep.has(file.storageName));
    const retentionChanged = workspace.settings.backupRetentionDays !== draft.settings.backupRetentionDays;
    workspace = draft;
    await Promise.all(removed.map(file => removeFile(uploadPath(file.storageName))));
    if (retentionChanged) {
      try {
        await backups.ensureDaily(draft.settings.backupRetentionDays);
      } catch (error) {
        // The workspace has committed. Retry the new retention policy on the next write.
        console.error('Could not apply backup retention:', error);
      }
    }
    return result;
  });
}

function storedFiles(data) {
  return [
    ...data.resources.filter(item => item.type === 'file'),
    ...(data.inbox ?? []).filter(item => item.type === 'file').map(item => item.fileMeta),
    ...(data.subjects ?? [])
      .filter(subject => isUploadedCover(subject.coverImage))
      .map(subject => ({ storageName: subject.coverImage, originalName: 'cover.img' })),
    // Soft-deleted items keep their bytes until they are permanently deleted or purged.
    ...(data.trash ?? []).flatMap(trashStoredFiles),
  ];
}

function uploadPath(storageName) {
  if (typeof storageName !== 'string' || !storagePattern.test(storageName)) invalid('Invalid stored file reference.');
  return path.join(uploadDir, storageName);
}

function find(collection, id) {
  identifier(id, 'item ID');
  const item = collection.find(entry => entry.id === id);
  if (!item) throw new RequestError(404, 'This item could not be found.');
  return item;
}

function newRecord(fields) {
  return { id: randomUUID(), ...fields, createdAt: new Date().toISOString() };
}

function publicResource(resource) {
  const { storageName, ...fields } = resource;
  if (resource.type === 'file') fields.fileUrl = '/api/resources/' + resource.id + '/file';
  return fields;
}

function publicWorkspace(data) {
  const { retiredStudyTargets, trash, ...fields } = data;
  return {
    ...fields,
    resources: data.resources.map(publicResource),
    inbox: data.inbox.map(publicInboxItem),
    trash: publicTrash(data),
  };
}

function publicInboxItem(item) {
  if (item.type !== 'file') return item;
  const { storageName, ...fileMeta } = item.fileMeta;
  return { ...item, fileMeta, fileUrl: '/api/inbox/' + item.id + '/file' };
}

// Keep only IDs so a timer can finish after its task moves or its subject is deleted.
function retireStudyTarget(draft, subjectId, taskId = null) {
  const targets = draft.retiredStudyTargets ??= [];
  if (!targets.some(target => target.subjectId === subjectId && target.taskId === taskId)) {
    targets.push({ subjectId, taskId });
  }
}

function validateStudyTarget(draft, fields) {
  const { subjectId, taskId } = fields;
  if (draft.subjects.some(subject => subject.id === subjectId) &&
    (!taskId || draft.tasks.some(task => task.id === taskId && task.subjectId === subjectId))) return;
  if (fields.method !== 'manual') {
    const matches = target => target.subjectId === subjectId && (!taskId || target.taskId === taskId);
    if (draft.retiredStudyTargets?.some(matches) || draft.studySessions.some(matches)) return;
  }
  invalid('Choose an existing subject and a task that belongs to it.');
}

async function regularFile(file) {
  try {
    const details = await lstat(file);
    if (details.isFile()) return details;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  throw new RequestError(404, 'The uploaded file is missing.');
}

// ---------------------------------------------------------------------------
// Trash: 30-day soft delete. Trashed items are moved out of the live collections (so no view,
// export or calendar can see them) and kept whole inside `workspace.trash`, along with their
// uploaded files, until they are restored, permanently deleted, or purged after 30 days.
// ---------------------------------------------------------------------------

function trashStoredFiles(entry) {
  const payload = entry?.payload ?? {};
  const files = [];
  if (Array.isArray(payload.resources)) files.push(...payload.resources.filter(item => item?.type === 'file'));
  if (payload.resource?.type === 'file') files.push(payload.resource);
  if (payload.item?.type === 'file' && payload.item.fileMeta) files.push(payload.item.fileMeta);
  if (isUploadedCover(payload.subject?.coverImage)) {
    files.push({ storageName: payload.subject.coverImage, originalName: 'cover.img' });
  }
  return files.filter(file => typeof file?.storageName === 'string');
}

function trashTime(entry) {
  const time = Date.parse(entry?.deletedAt);
  return Number.isNaN(time) ? Date.now() : time;
}

function addTrash(draft, itemType, payload, originalParentId) {
  const entry = {
    id: randomUUID(),
    itemType,
    ...(originalParentId ? { originalParentId } : {}),
    payload,
    deletedAt: new Date().toISOString(),
  };
  (draft.trash ??= []).push(entry);
  return entry;
}

function insertAt(list, item, index) {
  const position = Number.isInteger(index) ? Math.max(0, Math.min(index, list.length)) : list.length;
  list.splice(position, 0, item);
}

// Remember where removed tasks sat in the plan so a restore can put them back.
function planningSnapshot(draft, taskIds, subjectId = null) {
  const snapshot = { timeBlocks: [], topThree: [], roadmapOrder: [] };
  for (const [date, plan] of Object.entries(draft.dailyPlans ?? {})) {
    for (const block of plan?.timeBlocks ?? []) {
      if ((block.taskId && taskIds.has(block.taskId)) || (subjectId && block.subjectId === subjectId)) {
        snapshot.timeBlocks.push({ date, block: structuredClone(block) });
      }
    }
    for (const taskId of plan?.topThreeTaskIds ?? []) {
      if (taskIds.has(taskId)) snapshot.topThree.push({ date, taskId });
    }
  }
  draft.roadmapOrder.forEach((id, index) => {
    if (taskIds.has(id)) snapshot.roadmapOrder.push({ id, index });
  });
  return snapshot;
}

function forgetTasks(draft) {
  const taskIds = new Set(draft.tasks.map(task => task.id));
  draft.roadmapOrder = draft.roadmapOrder.filter(taskId => taskIds.has(taskId));
  pruneDailyPlans(draft, taskIds);
}

function restorePlanning(draft, planning = {}, subjectOverride = null) {
  const taskIds = new Set(draft.tasks.map(task => task.id));
  const subjectIds = new Set(draft.subjects.map(subject => subject.id));
  const planFor = date => {
    const plan = draft.dailyPlans[date] ??= { topThreeTaskIds: [], timeBlocks: [] };
    plan.topThreeTaskIds ??= [];
    plan.timeBlocks ??= [];
    return plan;
  };
  for (const { date, block } of planning.timeBlocks ?? []) {
    if (block.taskId && !taskIds.has(block.taskId)) continue;
    const wanted = subjectOverride ?? block.subjectId;
    const subjectId = wanted && subjectIds.has(wanted) ? wanted : null;
    const plan = planFor(date);
    const existing = plan.timeBlocks.find(item => item.id === block.id);
    if (existing) existing.subjectId = subjectId;
    else if (plan.timeBlocks.length < 100) plan.timeBlocks.push({ ...block, subjectId });
    plan.timeBlocks.sort((a, b) => a.startHour - b.startHour);
  }
  for (const { date, taskId } of planning.topThree ?? []) {
    if (!taskIds.has(taskId)) continue;
    const plan = planFor(date);
    if (plan.topThreeTaskIds.length < 3 && !plan.topThreeTaskIds.includes(taskId)) plan.topThreeTaskIds.push(taskId);
  }
  if (draft.roadmapOrder.length) {
    for (const { id, index } of [...(planning.roadmapOrder ?? [])].sort((a, b) => a.index - b.index)) {
      if (taskIds.has(id) && !draft.roadmapOrder.includes(id)) insertAt(draft.roadmapOrder, id, index);
    }
  }
}

function trashSubject(draft, subject) {
  const { id } = subject;
  const tasks = draft.tasks.filter(item => item.subjectId === id);
  const payload = {
    subject,
    index: draft.subjects.indexOf(subject),
    tasks,
    resources: draft.resources.filter(item => item.subjectId === id),
    reviewQueue: draft.reviewQueue.filter(item => item.subjectId === id),
    milestoneIds: (draft.milestones ?? []).filter(item => item.subjectId === id).map(item => item.id),
    planning: planningSnapshot(draft, new Set(tasks.map(task => task.id)), id),
  };
  retireStudyTarget(draft, id);
  for (const task of tasks) retireStudyTarget(draft, id, task.id);
  draft.subjects = draft.subjects.filter(item => item.id !== id);
  draft.tasks = draft.tasks.filter(item => item.subjectId !== id);
  draft.resources = draft.resources.filter(item => item.subjectId !== id);
  draft.reviewQueue = draft.reviewQueue.filter(item => item.subjectId !== id);
  for (const milestone of draft.milestones ?? []) {
    if (milestone.subjectId === id) milestone.subjectId = null;
  }
  forgetTasks(draft);
  return addTrash(draft, 'subject', payload);
}

function trashTask(draft, task) {
  const resources = draft.resources.filter(item => item.taskId === task.id);
  const resourceIds = new Set(resources.map(item => item.id));
  const reviewQueue = draft.reviewQueue.filter(item =>
    (item.refType === 'file' || item.refType === 'link') && resourceIds.has(item.refId));
  const payload = {
    task,
    index: draft.tasks.indexOf(task),
    resources,
    reviewQueue,
    planning: planningSnapshot(draft, new Set([task.id])),
  };
  retireStudyTarget(draft, task.subjectId, task.id);
  draft.tasks = draft.tasks.filter(item => item.id !== task.id);
  draft.resources = draft.resources.filter(item => item.taskId !== task.id);
  draft.reviewQueue = draft.reviewQueue.filter(item => !reviewQueue.includes(item));
  forgetTasks(draft);
  return addTrash(draft, 'task', payload, task.subjectId);
}

function trashResource(draft, resource) {
  const reviewQueue = draft.reviewQueue.filter(item =>
    (item.refType === 'file' || item.refType === 'link') && item.refId === resource.id);
  const payload = { resource, index: draft.resources.indexOf(resource), reviewQueue };
  draft.resources = draft.resources.filter(item => item.id !== resource.id);
  draft.reviewQueue = draft.reviewQueue.filter(item => !reviewQueue.includes(item));
  return addTrash(draft, resource.type === 'file' ? 'file' : 'link', payload, resource.subjectId);
}

function trashInboxItem(draft, item) {
  const payload = { item, index: draft.inbox.indexOf(item) };
  draft.inbox = draft.inbox.filter(entry => entry.id !== item.id);
  return addTrash(draft, 'inbox', payload);
}

function ensureFree(list, id, label) {
  if (list.some(item => item.id === id)) throw new RequestError(409, 'This ' + label + ' already exists in the workspace.');
}

function restoreTarget(draft, originalId, requestedId) {
  if (requestedId) return find(draft.subjects, requestedId).id;
  if (draft.subjects.some(subject => subject.id === originalId)) return originalId;
  throw new RequestError(409, 'The original subject is no longer available. Choose an active subject to restore into.',
    'parent-missing');
}

function restoreReviewItems(draft, items = []) {
  for (const item of items) {
    if (!draft.reviewQueue.some(entry => entry.id === item.id)) draft.reviewQueue.push(item);
  }
}

function restoreTrashEntry(draft, entry, requestedSubjectId) {
  const payload = entry.payload ?? {};
  const resources = payload.resources ?? [];
  let record;
  if (entry.itemType === 'subject') {
    const { subject } = payload;
    const tasks = payload.tasks ?? [];
    ensureFree(draft.subjects, subject.id, 'subject');
    for (const task of tasks) ensureFree(draft.tasks, task.id, 'task');
    for (const resource of resources) ensureFree(draft.resources, resource.id, 'material');
    insertAt(draft.subjects, subject, payload.index);
    draft.tasks.push(...tasks);
    draft.resources.push(...resources);
    restoreReviewItems(draft, payload.reviewQueue);
    for (const milestone of draft.milestones ?? []) {
      if (!milestone.subjectId && (payload.milestoneIds ?? []).includes(milestone.id)) milestone.subjectId = subject.id;
    }
    restorePlanning(draft, payload.planning);
    record = subject;
  } else if (entry.itemType === 'task') {
    const { task } = payload;
    ensureFree(draft.tasks, task.id, 'task');
    for (const resource of resources) ensureFree(draft.resources, resource.id, 'material');
    const subjectId = restoreTarget(draft, task.subjectId, requestedSubjectId);
    const moved = subjectId !== task.subjectId;
    if (moved) {
      task.subjectId = subjectId;
      for (const resource of resources) resource.subjectId = subjectId;
      for (const item of payload.reviewQueue ?? []) item.subjectId = subjectId;
    }
    insertAt(draft.tasks, task, payload.index);
    draft.resources.push(...resources);
    restoreReviewItems(draft, payload.reviewQueue);
    restorePlanning(draft, payload.planning, moved ? subjectId : null);
    record = task;
  } else if (entry.itemType === 'link' || entry.itemType === 'file') {
    const { resource } = payload;
    ensureFree(draft.resources, resource.id, 'material');
    const subjectId = restoreTarget(draft, resource.subjectId, requestedSubjectId);
    if (subjectId !== resource.subjectId) {
      resource.subjectId = subjectId;
      resource.taskId = null;
      for (const item of payload.reviewQueue ?? []) item.subjectId = subjectId;
    }
    // The task may have been deleted or moved while this material sat in the trash.
    if (resource.taskId && !draft.tasks.some(task => task.id === resource.taskId && task.subjectId === subjectId)) {
      resource.taskId = null;
    }
    insertAt(draft.resources, resource, payload.index);
    restoreReviewItems(draft, payload.reviewQueue);
    record = publicResource(resource);
  } else {
    const { item } = payload;
    ensureFree(draft.inbox, item.id, 'Inbox entry');
    insertAt(draft.inbox, item, payload.index);
    record = publicInboxItem(item);
  }
  draft.trash = draft.trash.filter(item => item.id !== entry.id);
  return { itemType: entry.itemType, record };
}

function trashName(entry) {
  const payload = entry.payload ?? {};
  let name;
  if (entry.itemType === 'subject') name = payload.subject?.name;
  else if (entry.itemType === 'task') name = payload.task?.title;
  else if (entry.itemType === 'inbox') name = payload.item?.type === 'file' ? payload.item.fileMeta?.originalName : payload.item?.content;
  else name = payload.resource?.title;
  return String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';
}

function trashDetail(entry) {
  const payload = entry.payload ?? {};
  const count = (list, noun) => (list?.length ?? 0) + ' ' + noun + (list?.length === 1 ? '' : 's');
  if (entry.itemType === 'subject') return count(payload.tasks, 'task') + ' · ' + count(payload.resources, 'material');
  if (entry.itemType === 'task' && payload.resources?.length) return count(payload.resources, 'attachment');
  if (entry.itemType === 'file') return payload.resource?.originalName ?? '';
  if (entry.itemType === 'link') return payload.resource?.url ?? '';
  return '';
}

function publicTrash(data, now = Date.now()) {
  const trashedSubjects = new Map((data.trash ?? [])
    .filter(entry => entry.itemType === 'subject' && entry.payload?.subject?.id)
    .map(entry => [entry.payload.subject.id, entry]));
  return (data.trash ?? []).map(entry => {
    const expires = trashTime(entry) + trashRetentionMs;
    const parentId = entry.originalParentId ?? null;
    const parent = parentId && data.subjects.find(subject => subject.id === parentId);
    const parentEntry = parentId && !parent ? trashedSubjects.get(parentId) : null;
    return {
      id: entry.id,
      itemType: entry.itemType,
      name: trashName(entry),
      detail: trashDetail(entry),
      originalParentId: parentId,
      parentName: parent?.name ?? parentEntry?.payload.subject.name ?? null,
      parentTrashId: parentEntry?.id ?? null,
      deletedAt: entry.deletedAt,
      expiresAt: new Date(expires).toISOString(),
      daysRemaining: Math.max(0, Math.ceil((expires - now) / (24 * 60 * 60 * 1000))),
    };
  }).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

// Permanently drops entries older than the retention window. update() then removes any upload
// that is no longer referenced by the workspace or the remaining trash.
async function purgeExpiredTrash() {
  const cutoff = Date.now() - trashRetentionMs;
  if (!workspace.trash.some(entry => trashTime(entry) <= cutoff)) return 0;
  return update(draft => {
    const before = draft.trash.length;
    draft.trash = draft.trash.filter(entry => trashTime(entry) > cutoff);
    return before - draft.trash.length;
  });
}

await purgeExpiredTrash();
setInterval(() => {
  purgeExpiredTrash().catch(error => console.error('Could not purge expired trash:', error));
}, 6 * 60 * 60 * 1000).unref();

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Frame-Options', 'DENY');
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.get('host') ?? '')) {
    return next(new RequestError(403, 'Open Study Desk using its local address.'));
  }
  if (req.path.startsWith('/api/')) {
    res.set('Cache-Control', 'no-store');
    const origin = req.get('origin');
    if (req.get('sec-fetch-site') === 'cross-site' || (origin && origin !== 'http://' + req.get('host'))) {
      return next(new RequestError(403, 'Open Study Desk directly to access workspace data.'));
    }
  }
  next();
});

const jsonBackup = express.json({ limit: '144mb' });
app.post('/api/import', jsonBackup, async (req, res) => {
  const restored = await update((draft, addedFiles) => restoreWorkspace(object(req.body), draft, addedFiles));
  res.json(publicWorkspace(restored));
});
app.use('/api', express.json({ limit: '512kb' }));
app.get('/api/workspace', (_req, res) => res.json(publicWorkspace(workspace)));

app.get('/api/backups', async (_req, res) => res.json(await queue(backups.list)));
app.post('/api/backups/now', async (_req, res) => {
  res.status(201).json(await queue(async () => {
    await backups.ensureDaily(workspace.settings.backupRetentionDays);
    return backups.snapshot('workspace');
  }));
});
app.get('/api/backups/:filename/download', async (req, res) => {
  const bytes = await queue(() => backups.read(req.params.filename));
  res.attachment(req.params.filename).type('application/json').send(bytes);
});
app.post('/api/backups/:filename/restore', async (req, res) => {
  const { filename } = req.params;
  const restored = await update(async (draft, addedFiles) => {
    const bytes = await backups.read(filename);
    let input;
    try { input = JSON.parse(bytes); } catch { invalid('The snapshot contains invalid JSON.'); }
    await restoreWorkspace(object(input), draft, addedFiles, filename);
    await backups.snapshot('pre-restore');
    return draft;
  });
  res.json(publicWorkspace(restored));
});
app.get('/api/subjects/:id/export-md', (req, res) => {
  const subject = find(workspace.subjects, req.params.id);
  const { filename, markdown } = exportSubjectMarkdown(subject, workspace);
  res.attachment(filename).type('text/markdown').send(markdown);
});

app.put('/api/subjects/:id/flashcards/:cardId/review', async (req, res) => {
  const body = object(req.body);
  const result = choice(body.result, ['again', 'good'], 'recall result');
  const reviewedAt = timestamp(body.reviewedAt);
  const { cardId } = req.params;
  if (!/^[a-f0-9]{64}$/.test(cardId)) invalid('Invalid flashcard ID.');
  const stats = await update(draft => {
    if (body.workspaceId !== draft.workspaceId) throw new RequestError(409, 'The workspace has been replaced.');
    const subject = find(draft.subjects, req.params.id);
    const exists = analyzeNote(subject.notes).cards.some(card => createHash('sha256').update(card.key).digest('hex') === cardId);
    if (!exists) throw new RequestError(409, 'This card changed. Reopen Quick Recall to study the saved notes.');
    const history = subject.flashcardStats ??= {};
    const previous = history[cardId];
    if (previous?.reviewedAt === reviewedAt && previous.lastResult === result) return previous;
    if (previous && Date.parse(previous.reviewedAt) >= Date.parse(reviewedAt)) {
      throw new RequestError(409, 'This card has a newer review. Reopen Quick Recall.');
    }
    const streak = result === 'good' ? Math.min(Number.MAX_SAFE_INTEGER, (previous?.streak ?? 0) + 1) : 0;
    return history[cardId] = { lastResult: result, streak, reviewedAt };
  });
  res.json(stats);
});

app.post('/api/workspace/:action', async (req, res) => {
  const action = choice(req.params.action, ['sample', 'reset'], 'workspace action');
  if (object(req.body).confirm !== true) invalid('Confirm the workspace replacement.');
  const result = await update(async (draft, addedFiles) => {
    if (action === 'reset') return Object.assign(draft, emptyWorkspace());
    const sample = starterWorkspace(true);
    const content = '# Graph traversal practice\n\nCompare the order in which each algorithm visits the nodes.\n\n' +
      '- Sketch a graph with six nodes.\n- Trace breadth-first search from two different starting points.\n- Repeat with depth-first search.\n';
    const storageName = randomUUID();
    const file = uploadPath(storageName);
    addedFiles.push(file);
    await writeFile(file, content, { flag: 'wx', mode: 0o600, flush: true });
    const fileResource = newRecord({
      subjectId: sample.subjects[0].id, taskId: sample.tasks[3].id, type: 'file', title: 'Graph traversal worksheet',
      originalName: 'graph-traversal.md', storageName, size: Buffer.byteLength(content), category: 'Practice',
      tags: ['exam', 'reference'], readingStatus: 'In Progress',
    });
    sample.resources.push(fileResource);
    sample.reviewQueue.push({
      id: randomUUID(),
      title: fileResource.title,
      subjectId: fileResource.subjectId,
      refType: 'file',
      refId: fileResource.id,
      stage: 1,
      nextReviewDate: sample.tasks[3].deadline,
      history: [],
    });
    return Object.assign(draft, sample);
  });
  res.json(publicWorkspace(result));
});

app.patch('/api/focus', async (req, res) => {
  const settings = await update(draft => {
    const fields = focusPreferences({ ...draft.focus, ...object(req.body) });
    Object.assign(draft.focus, fields);
    return fields;
  });
  res.json(settings);
});

for (const [collection, fields] of [['playlist', videoFields], ['quotes', quoteFields]]) {
  const base = '/api/focus/' + collection;
  app.post(base, async (req, res) => {
    const item = await update(draft => {
      const record = { id: randomUUID(), ...fields(object(req.body)) };
      draft.focus[collection].push(record);
      return record;
    });
    res.status(201).json(item);
  });
  app.route(base + '/:id').patch(async (req, res) => {
    const item = await update(draft => {
      const record = find(draft.focus[collection], req.params.id);
      Object.assign(record, fields({ ...record, ...object(req.body) }));
      return record;
    });
    res.json(item);
  }).delete(async (req, res) => {
    await update(draft => {
      const list = draft.focus[collection];
      const item = find(list, req.params.id);
      list.splice(list.indexOf(item), 1);
    });
    res.sendStatus(204);
  });
}

app.patch('/api/focus/playlist/:id/move', async (req, res) => {
  const offset = choice(object(req.body).offset, [-1, 1], 'playlist move');
  const playlist = await update(draft => {
    const list = draft.focus.playlist;
    const index = list.indexOf(find(list, req.params.id));
    const next = index + offset;
    if (next >= 0 && next < list.length) [list[index], list[next]] = [list[next], list[index]];
    return list;
  });
  res.json(playlist);
});

app.post('/api/study-sessions', async (req, res) => {
  const body = object(req.body);
  const id = body.id == null ? randomUUID() : identifier(body.id, 'session ID');
  const fields = sessionFields(body);
  const { item, created } = await update(draft => {
    if (body.workspaceId != null && body.workspaceId !== draft.workspaceId) {
      throw new RequestError(409, 'The workspace has been replaced. Reopen Focus Studio to start a new session.');
    }
    const existing = draft.studySessions.find(record => record.id === id);
    if (existing) {
      if (Object.entries(fields).some(([key, value]) => existing[key] !== value)) {
        throw new RequestError(409, 'This study session ID is already in use.');
      }
      return { item: existing, created: false };
    }
    validateStudyTarget(draft, fields);
    const item = { id, ...fields };
    draft.studySessions.push(item);
    return { item, created: true };
  });
  res.status(created ? 201 : 200).json(item);
});

app.patch('/api/study-sessions/:id', async (req, res) => {
  const body = object(req.body);
  if (!Object.hasOwn(body, 'summary') && !Object.hasOwn(body, 'focusRating')) {
    invalid('Provide a session summary or focus rating to update.');
  }
  const item = await update(draft => {
    const record = find(draft.studySessions, req.params.id);
    if (Object.hasOwn(body, 'summary')) record.summary = sessionSummaryField(body.summary);
    if (Object.hasOwn(body, 'focusRating')) record.focusRating = focusRatingField(body.focusRating);
    return record;
  });
  res.json(item);
});

app.get('/api/parking-lot', (_req, res) => res.json(workspace.parkingLot));
app.post('/api/parking-lot', async (req, res) => {
  const item = await update(draft => {
    const record = newRecord(parkingLotFields(object(req.body)));
    draft.parkingLot.push(record);
    return record;
  });
  res.status(201).json(item);
});
app.delete('/api/parking-lot', async (req, res) => {
  if (req.query.resolved !== 'true') invalid('Specify resolved=true to clear archived thoughts.');
  await update(draft => {
    draft.parkingLot = draft.parkingLot.filter(item => !item.resolved);
  });
  res.sendStatus(204);
});
app.route('/api/parking-lot/:id').patch(async (req, res) => {
  const item = await update(draft => {
    const record = find(draft.parkingLot, req.params.id);
    Object.assign(record, parkingLotFields({ ...record, ...object(req.body) }));
    return record;
  });
  res.json(item);
}).delete(async (req, res) => {
  await update(draft => {
    const item = find(draft.parkingLot, req.params.id);
    draft.parkingLot.splice(draft.parkingLot.indexOf(item), 1);
  });
  res.sendStatus(204);
});
app.post('/api/parking-lot/:id/send-to-inbox', async (req, res) => {
  const result = await update(draft => {
    const item = find(draft.parkingLot, req.params.id);
    const detected = capturedUrl(item.text);
    const type = detected ? 'link' : 'note';
    const fields = inboxFields({ content: item.text, url: detected || undefined }, type);
    const inboxItem = newRecord(fields);
    draft.inbox.push(inboxItem);
    draft.parkingLot.splice(draft.parkingLot.indexOf(item), 1);
    return { inboxItem: publicInboxItem(inboxItem), removedId: item.id };
  });
  res.status(201).json(result);
});

app.get('/api/review-queue', (_req, res) => res.json(workspace.reviewQueue));
app.post('/api/review-queue', async (req, res) => {
  const body = object(req.body);
  const { item, created } = await update(draft => {
    const fields = reviewQueueFields(body, draft);
    if (fields.refType !== 'custom' && fields.refId) {
      const existing = draft.reviewQueue.find(entry => entry.refType === fields.refType && entry.refId === fields.refId);
      if (existing) return { item: existing, created: false };
    }
    const record = { id: randomUUID(), ...fields };
    draft.reviewQueue.push(record);
    return { item: record, created: true };
  });
  res.status(created ? 201 : 200).json(item);
});
app.route('/api/review-queue/:id').patch(async (req, res) => {
  const item = await update(draft => {
    const record = find(draft.reviewQueue, req.params.id);
    Object.assign(record, reviewQueueFields({ ...record, ...object(req.body) }, draft, { strictRef: false }));
    return record;
  });
  res.json(item);
}).delete(async (req, res) => {
  await update(draft => {
    const record = find(draft.reviewQueue, req.params.id);
    draft.reviewQueue.splice(draft.reviewQueue.indexOf(record), 1);
  });
  res.sendStatus(204);
});
app.post('/api/review-queue/:id/grade', async (req, res) => {
  const body = object(req.body);
  const result = choice(body.result, reviewResults, 'review result');
  const today = body.date ? calendarDate(body.date, 'review date') : studyDate();
  if (!today) invalid('Invalid review date.');
  const item = await update(draft => {
    const record = find(draft.reviewQueue, req.params.id);
    const updated = gradeReviewItem(record, result, today);
    Object.assign(record, updated);
    return record;
  });
  res.json(item);
});

app.get('/api/weekly-reviews', (_req, res) => res.json(workspace.weeklyReviews));
app.get('/api/weekly-reviews/:weekKey', (req, res) => {
  const { weekKey } = req.params;
  if (!isoWeekRange(weekKey)) invalid('Invalid ISO week key (expected YYYY-Www).');
  const existing = workspace.weeklyReviews.find(item => item.weekKey === weekKey);
  res.json(existing ?? { weekKey, wins: '', blockers: '', nextWeekFocus: '', updatedAt: null });
});
const saveWeeklyReview = async (req, res) => {
  const { weekKey } = req.params;
  if (!isoWeekRange(weekKey)) invalid('Invalid ISO week key (expected YYYY-Www).');
  const body = object(req.body);
  const item = await update(draft => {
    const existing = draft.weeklyReviews.find(entry => entry.weekKey === weekKey);
    const merged = weeklyReviewFields({
      ...(existing ?? {}),
      ...body,
      updatedAt: new Date().toISOString(),
    }, weekKey);
    if (existing) {
      Object.assign(existing, merged);
      return existing;
    }
    draft.weeklyReviews.push(merged);
    return merged;
  });
  res.json(item);
};
app.route('/api/weekly-reviews/:weekKey').put(saveWeeklyReview).patch(saveWeeklyReview);

function roadmapIds(value, tasks) {
  if (!Array.isArray(value)) invalid('Roadmap order must be a list of task IDs.');
  const ids = new Set(tasks.map(task => task.id));
  const seen = new Set();
  for (const id of value) {
    identifier(id, 'roadmap task');
    if (!ids.has(id)) invalid('The roadmap contains a task that no longer exists.');
    if (seen.has(id)) invalid('A task can appear only once in the roadmap order.');
    seen.add(id);
  }
  return seen;
}

app.patch('/api/roadmap/order', async (req, res) => {
  const { roadmapOrder } = object(req.body);
  const order = await update(draft => {
    const moved = roadmapIds(roadmapOrder, draft.tasks);
    if (moved.size < 2) invalid('Choose at least two tasks to reorder.');
    const replacements = roadmapOrder.values();
    draft.roadmapOrder = sequenceTasks(draft.tasks, draft.roadmapOrder)
      .map(task => moved.has(task.id) ? replacements.next().value : task.id);
    return draft.roadmapOrder;
  });
  res.json({ roadmapOrder: order });
});

function addTask(draft, task) {
  if (draft.roadmapOrder.length) {
    draft.roadmapOrder = sequenceTasks(draft.tasks, draft.roadmapOrder).map(item => item.id);
    draft.roadmapOrder.push(task.id);
  }
  draft.tasks.push(task);
}

for (const [name, fields] of [['subjects', subjectFields], ['tasks', taskFields]]) {
  const base = '/api/' + name;
  app.get(base, (req, res) => {
    const { subjectId } = req.query;
    if (name === 'tasks' && subjectId) identifier(subjectId, 'subject filter');
    const records = workspace[name];
    res.json(name === 'tasks' && subjectId ? records.filter(item => item.subjectId === subjectId) : records);
  });
  app.get(base + '/:id', (req, res) => res.json(find(workspace[name], req.params.id)));
  app.post(base, async (req, res) => {
    const item = await update(draft => {
      const record = newRecord(fields(object(req.body), draft));
      if (name === 'tasks') addTask(draft, record);
      else draft.subjects.push(record);
      return record;
    });
    res.status(201).json(item);
  });
  const edit = async (req, res) => {
    const item = await update(draft => {
      const record = find(draft[name], req.params.id);
      const body = object(req.body);
      if (body.workspaceId != null && body.workspaceId !== draft.workspaceId) throw new RequestError(409, 'The workspace has been replaced.');
      const changes = fields(
        { ...(req.method === 'PATCH' ? record : {}), ...body },
        draft,
        name === 'subjects' ? { currentCover: record.coverImage } : undefined,
      );
      if (name === 'tasks' && changes.subjectId !== record.subjectId) retireStudyTarget(draft, record.subjectId, record.id);
      if (name === 'tasks') {
        if (body.stopRepeating === true) changes.recurrence = null;
        const transitioningToDone = record.status !== 'Done' && changes.status === 'Done';
        Object.assign(record, changes);
        if (transitioningToDone && record.recurrence?.enabled && !body.skipRollover) {
          applyTaskRollover(record, body.completedDate);
        } else if (transitioningToDone) {
          record.completedAt = new Date().toISOString();
        } else if (changes.status !== 'Done') {
          delete record.completedAt;
        }
        for (const resource of draft.resources.filter(item => item.taskId === record.id)) {
          resource.subjectId = record.subjectId;
        }
        for (const plan of Object.values(draft.dailyPlans ?? {})) {
          for (const block of plan.timeBlocks ?? []) {
            if (block.taskId === record.id) block.subjectId = record.subjectId;
          }
        }
      } else {
        Object.assign(record, changes);
      }
      return record;
    });
    res.json(item);
  };
  app.route(base + '/:id').patch(edit).put(edit).delete(async (req, res) => {
    // Soft delete: the item (and everything that belongs to it) moves to the trash.
    const entry = await update(draft => {
      const record = find(draft[name], req.params.id);
      return name === 'subjects' ? trashSubject(draft, record) : trashTask(draft, record);
    });
    res.set('X-Trash-Id', entry.id).sendStatus(204);
  });
}

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (_req, _file, callback) => callback(null, randomUUID()),
  }),
  limits: { fileSize: maxFileSize, files: 1, fields: 8, fieldSize: 512 * 1024 },
  defParamCharset: 'utf8',
});

app.get('/api/resources', (req, res) => {
  const { subjectId, taskId } = req.query;
  if (subjectId) identifier(subjectId, 'subject filter');
  if (taskId) identifier(taskId, 'task filter');
  res.json(workspace.resources
    .filter(item => (!subjectId || item.subjectId === subjectId) && (!taskId || item.taskId === taskId))
    .map(publicResource));
});
app.get('/api/resources/:id', (req, res) => res.json(publicResource(find(workspace.resources, req.params.id))));
const uploadFile = upload.single('file');
function parseUpload(req, res, next) {
  uploadFile(req, res, error => {
    if (error && !(error instanceof multer.MulterError) && /boundary|unexpected end of (form|file)|malformed part header/i.test(error.message)) {
      return next(new RequestError(400, 'The upload form is incomplete.'));
    }
    next(error);
  });
}

async function uploadedFile(file, addedFiles) {
  if (!file) return;
  addedFiles.push(file.path);
  const originalName = fileName(file.originalname);
  await syncFile(file.path);
  return { originalName, storageName: file.filename, size: file.size };
}

app.post('/api/resources', parseUpload, async (req, res) => {
  const file = req.file;
  const item = await update(async (draft, addedFiles) => {
    const metadata = await uploadedFile(file, addedFiles);
    const data = object(req.body);
    const type = file ? 'file' : 'link';
    if (data.type && data.type !== type) invalid(file ? 'Choose File for an upload.' : 'Choose a file to upload.');
    const tags = typeof data.tags === 'string' && req.is('multipart/form-data') ? data.tags.split(',') : data.tags;
    const fields = resourceFields({ ...data, tags, title: data.title || metadata?.originalName }, draft, type);
    const resource = newRecord({ ...fields, ...metadata });
    draft.resources.push(resource);
    return resource;
  });
  res.status(201).json(publicResource(item));
});

app.get('/api/inbox', (_req, res) => res.json(workspace.inbox.map(publicInboxItem)));
app.get('/api/inbox/:id', (req, res) => res.json(publicInboxItem(find(workspace.inbox, req.params.id))));
app.post('/api/inbox', parseUpload, async (req, res) => {
  const item = await update(async (draft, addedFiles) => {
    const fileMeta = await uploadedFile(req.file, addedFiles);
    const body = object(req.body);
    const detected = typeof body.content === 'string' && capturedUrl(body.content);
    const type = fileMeta ? 'file' : body.type ?? (body.url || detected ? 'link' : 'note');
    choice(type, fileMeta ? ['file'] : ['note', 'link'], 'Inbox type');
    const fields = inboxFields({ ...body, content: body.content || fileMeta?.originalName }, type);
    const record = newRecord(fileMeta ? { ...fields, fileMeta } : fields);
    draft.inbox.push(record);
    return record;
  });
  res.status(201).json(publicInboxItem(item));
});
app.delete('/api/inbox/:id', async (req, res) => {
  const entry = await update(draft => trashInboxItem(draft, find(draft.inbox, req.params.id)));
  res.set('X-Trash-Id', entry.id).sendStatus(204);
});

app.post('/api/inbox/:id/move', async (req, res) => {
  const result = await update(draft => {
    const item = find(draft.inbox, req.params.id);
    const data = object(req.body);
    const subject = find(draft.subjects, data.subjectId);
    const type = choice(data.type, item.type === 'file' ? ['task', 'file'] : ['task', 'link', 'note'], 'destination type');
    let record;
    if (type === 'note') {
      const content = item.url && item.url !== item.content ? item.content + '\n' + item.url : item.content;
      subject.notes = string([subject.notes, content].filter(Boolean).join('\n\n'), 'Subject notes', 100000);
      record = subject;
    } else if (type === 'task') {
      record = newRecord(taskFields({ subjectId: subject.id, title: data.title, deadline: data.deadline,
        priority: data.priority, notes: [item.content, item.url !== item.content && item.url].filter(Boolean).join('\n') }, draft));
      addTask(draft, record);
    }
    if (type === 'link' || item.type === 'file') {
      const resource = newRecord({
        ...resourceFields({ subjectId: subject.id, taskId: type === 'task' ? record.id : null,
          title: type === 'task' ? item.fileMeta.originalName : data.title, url: data.url ?? item.url }, draft, item.type === 'file' ? 'file' : 'link'),
        ...item.fileMeta,
      });
      draft.resources.push(resource);
      record ??= publicResource(resource);
    }
    draft.inbox.splice(draft.inbox.indexOf(item), 1);
    return { type, record };
  });
  res.json(result);
});
const editResource = async (req, res) => {
  const item = await update(draft => {
    const record = find(draft.resources, req.params.id);
    const body = object(req.body);
    if (body.type && body.type !== record.type) invalid('Resource type is fixed. Add a new material to use a different type.');
    const data = { ...(req.method === 'PATCH' ? record : {}), ...body };
    if (Object.hasOwn(body, 'taskId') && body.taskId && !Object.hasOwn(body, 'subjectId')) delete data.subjectId;
    Object.assign(record, resourceFields(data, draft, record.type));
    return record;
  });
  res.json(publicResource(item));
};
app.route('/api/resources/:id').patch(editResource).put(editResource).delete(async (req, res) => {
  const entry = await update(draft => trashResource(draft, find(draft.resources, req.params.id)));
  res.set('X-Trash-Id', entry.id).sendStatus(204);
});

// --- Trash -----------------------------------------------------------------
app.get('/api/trash', (_req, res) => res.json(publicTrash(workspace)));
app.post('/api/trash/:id/restore', async (req, res) => {
  const body = req.body == null ? {} : object(req.body);
  const requestedSubjectId = body.subjectId == null || body.subjectId === '' ? null : identifier(body.subjectId, 'subject');
  const result = await update(draft => restoreTrashEntry(draft, find(draft.trash, req.params.id), requestedSubjectId));
  res.json(result);
});
app.delete('/api/trash/:id', async (req, res) => {
  await update(draft => {
    const entry = find(draft.trash, req.params.id);
    draft.trash = draft.trash.filter(item => item.id !== entry.id);
  });
  res.sendStatus(204);
});
app.delete('/api/trash', async (_req, res) => {
  const removed = await update(draft => {
    const count = draft.trash.length;
    draft.trash = [];
    return count;
  });
  res.set('X-Trash-Removed', String(removed)).sendStatus(204);
});

// --- Calendar export -------------------------------------------------------
app.get('/api/export/calendar.ics', (req, res) => {
  const { subjectId, includeTimeBlocks } = req.query;
  const scope = subjectId === undefined || subjectId === '' ? '' : find(workspace.subjects, subjectId).id;
  const withBlocks = includeTimeBlocks === undefined || includeTimeBlocks === ''
    ? false
    : ['true', '1'].includes(choice(includeTimeBlocks, ['true', 'false', '1', '0'], 'includeTimeBlocks option'));
  const calendar = buildCalendar(workspace, { subjectId: scope, includeTimeBlocks: withBlocks });
  res.attachment(calendarFilename());
  res.set('Content-Type', 'text/calendar; charset=utf-8');
  res.send(calendar);
});

for (const collection of ['tasks', 'resources']) {
  const updateTag = async (req, res) => {
    const [tag] = tagFields([req.params.tag]);
    if (!tag) invalid('Enter a tag.');
    const tags = await update(draft => {
      const item = find(draft[collection], req.params.id);
      const next = req.method === 'DELETE' ? item.tags.filter(value => value !== tag) : [...item.tags, tag];
      item.tags = tagFields(next);
      return item.tags;
    });
    res.json({ tags });
  };
  app.route('/api/' + collection + '/:id/tags/:tag').put(updateTag).delete(updateTag);
}

app.get('/api/daily-plans', (_req, res) => res.json(workspace.dailyPlans));
app.get('/api/daily-plans/:date', (req, res) => {
  const date = calendarDate(req.params.date, 'daily plan date');
  if (!date) invalid('Invalid daily plan date.');
  const plan = workspace.dailyPlans[date];
  res.json({
    date,
    topThreeTaskIds: plan?.topThreeTaskIds ?? [],
    timeBlocks: plan?.timeBlocks ?? [],
  });
});
const saveDailyPlan = async (req, res) => {
  const date = calendarDate(req.params.date, 'daily plan date');
  if (!date) invalid('Invalid daily plan date.');
  const body = object(req.body);
  const plan = await update(draft => {
    const entry = dailyPlanFields(body, draft, draft.dailyPlans[date]);
    draft.dailyPlans[date] = entry;
    return { date, ...entry };
  });
  res.json(plan);
};
app.route('/api/daily-plans/:date').put(saveDailyPlan).patch(saveDailyPlan);

app.get('/api/daily-plans/:date/time-blocks', (req, res) => {
  const date = calendarDate(req.params.date, 'daily plan date');
  if (!date) invalid('Invalid daily plan date.');
  res.json(workspace.dailyPlans[date]?.timeBlocks ?? []);
});
app.post('/api/daily-plans/:date/time-blocks', async (req, res) => {
  const date = calendarDate(req.params.date, 'daily plan date');
  if (!date) invalid('Invalid daily plan date.');
  const body = object(req.body);
  const block = await update(draft => {
    const plan = draft.dailyPlans[date] ??= { topThreeTaskIds: [], timeBlocks: [] };
    plan.timeBlocks ??= [];
    if (plan.timeBlocks.length >= 100) invalid('A daily plan can have up to 100 time blocks.');
    const record = { id: randomUUID(), ...timeBlockFields(body, draft) };
    plan.timeBlocks.push(record);
    plan.timeBlocks.sort((a, b) => a.startHour - b.startHour);
    return record;
  });
  res.status(201).json(block);
});
const editTimeBlock = async (req, res) => {
  const date = calendarDate(req.params.date, 'daily plan date');
  if (!date) invalid('Invalid daily plan date.');
  const body = object(req.body);
  const block = await update(draft => {
    const plan = draft.dailyPlans[date];
    if (!plan || !Array.isArray(plan.timeBlocks)) throw new RequestError(404, 'This item could not be found.');
    const record = find(plan.timeBlocks, req.params.blockId);
    const merged = { ...(req.method === 'PATCH' ? record : {}), ...body };
    Object.assign(record, timeBlockFields(merged, draft));
    plan.timeBlocks.sort((a, b) => a.startHour - b.startHour);
    return record;
  });
  res.json(block);
};
app.route('/api/daily-plans/:date/time-blocks/:blockId').patch(editTimeBlock).put(editTimeBlock).delete(async (req, res) => {
  const date = calendarDate(req.params.date, 'daily plan date');
  if (!date) invalid('Invalid daily plan date.');
  await update(draft => {
    const plan = draft.dailyPlans[date];
    if (!plan || !Array.isArray(plan.timeBlocks)) throw new RequestError(404, 'This item could not be found.');
    const record = find(plan.timeBlocks, req.params.blockId);
    plan.timeBlocks.splice(plan.timeBlocks.indexOf(record), 1);
  });
  res.sendStatus(204);
});

app.get('/api/milestones', (_req, res) => res.json(workspace.milestones));
app.get('/api/milestones/:id', (req, res) => res.json(find(workspace.milestones, req.params.id)));
app.post('/api/milestones', async (req, res) => {
  const body = object(req.body);
  const item = await update(draft => {
    const record = { id: randomUUID(), ...milestoneFields(body, draft) };
    draft.milestones.push(record);
    return record;
  });
  res.status(201).json(item);
});
const editMilestone = async (req, res) => {
  const body = object(req.body);
  const item = await update(draft => {
    const record = find(draft.milestones, req.params.id);
    Object.assign(record, milestoneFields({ ...(req.method === 'PATCH' ? record : {}), ...body }, draft));
    return record;
  });
  res.json(item);
};
app.route('/api/milestones/:id').patch(editMilestone).put(editMilestone).delete(async (req, res) => {
  await update(draft => {
    const record = find(draft.milestones, req.params.id);
    draft.milestones.splice(draft.milestones.indexOf(record), 1);
  });
  res.sendStatus(204);
});

app.get('/api/templates', (_req, res) => res.json(workspace.templates));
app.get('/api/templates/:id', (req, res) => res.json(find(workspace.templates, req.params.id)));
app.post('/api/templates', async (req, res) => {
  const body = object(req.body);
  const item = await update(draft => {
    const record = { id: randomUUID(), ...templateFields(body) };
    draft.templates.push(record);
    return record;
  });
  res.status(201).json(item);
});
app.post('/api/templates/from-subject/:subjectId', async (req, res) => {
  const body = req.body == null ? {} : object(req.body);
  const item = await update(draft => {
    const subject = find(draft.subjects, req.params.subjectId);
    const derived = deriveTemplateFromSubject(subject, draft.tasks, draft.roadmapOrder);
    const fields = templateFields({
      ...derived,
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.icon !== undefined ? { icon: body.icon } : {}),
    });
    const record = { id: randomUUID(), ...fields };
    draft.templates.push(record);
    return record;
  });
  res.status(201).json(item);
});
const editTemplate = async (req, res) => {
  const body = object(req.body);
  const item = await update(draft => {
    const record = find(draft.templates, req.params.id);
    Object.assign(record, templateFields({ ...(req.method === 'PATCH' ? record : {}), ...body }));
    return record;
  });
  res.json(item);
};
app.route('/api/templates/:id').patch(editTemplate).put(editTemplate).delete(async (req, res) => {
  await update(draft => {
    const record = find(draft.templates, req.params.id);
    draft.templates.splice(draft.templates.indexOf(record), 1);
  });
  res.sendStatus(204);
});

app.post('/api/subjects/from-template', async (req, res) => {
  const body = object(req.body);
  const result = await update(draft => {
    const template = find(draft.templates, body.templateId);
    const baseDate = body.startDate == null || body.startDate === ''
      ? studyDate()
      : calendarDate(body.startDate, 'start date');
    if (!baseDate) invalid('Invalid start date.');
    const subject = newRecord(subjectFields({
      name: body.name ?? template.name,
      icon: body.icon ?? template.icon,
      color: body.color ?? 'sage',
      description: body.description ?? '',
      notes: body.notes ?? template.defaultNotes,
    }));
    draft.subjects.push(subject);
    const tasks = template.defaultTasks.map(defaultTask => {
      const deadline = addDays(baseDate, defaultTask.offsetDaysFromStart);
      const task = newRecord(taskFields({
        subjectId: subject.id,
        title: defaultTask.title,
        status: 'Not Started',
        priority: defaultTask.priority,
        estimatedMinutes: defaultTask.estimatedMinutes,
        startDate: baseDate,
        deadline,
      }, draft));
      addTask(draft, task);
      return task;
    });
    return { subject, tasks };
  });
  res.status(201).json(result);
});

app.post('/api/tasks/:id/subtasks', async (req, res) => {
  const body = object(req.body);
  const subtask = await update(draft => {
    const task = find(draft.tasks, req.params.id);
    if (task.subtasks.length >= 100) invalid('A task can have up to 100 subtasks.');
    const record = { id: randomUUID(), ...subtaskItemFields(body) };
    task.subtasks.push(record);
    return record;
  });
  res.status(201).json(subtask);
});

app.patch('/api/tasks/:id/subtasks/order', async (req, res) => {
  const { subtaskIds } = object(req.body);
  if (!Array.isArray(subtaskIds)) invalid('Subtask order must be a list of subtask IDs.');
  const subtasks = await update(draft => {
    const task = find(draft.tasks, req.params.id);
    if (subtaskIds.length !== task.subtasks.length) invalid('Include every subtask ID when reordering.');
    const map = new Map(task.subtasks.map(item => [item.id, item]));
    const seen = new Set();
    task.subtasks = subtaskIds.map(id => {
      identifier(id, 'subtask ID');
      if (seen.has(id) || !map.has(id)) invalid('Invalid subtask order.');
      seen.add(id);
      return map.get(id);
    });
    return task.subtasks;
  });
  res.json(subtasks);
});

app.patch('/api/tasks/:id/subtasks/:subtaskId/move', async (req, res) => {
  const offset = choice(object(req.body).offset, [-1, 1], 'subtask move');
  const subtasks = await update(draft => {
    const task = find(draft.tasks, req.params.id);
    const list = task.subtasks;
    const index = list.indexOf(find(list, req.params.subtaskId));
    const next = index + offset;
    if (next >= 0 && next < list.length) [list[index], list[next]] = [list[next], list[index]];
    return list;
  });
  res.json(subtasks);
});

app.route('/api/tasks/:id/subtasks/:subtaskId').patch(async (req, res) => {
  const body = object(req.body);
  const subtask = await update(draft => {
    const task = find(draft.tasks, req.params.id);
    const record = find(task.subtasks, req.params.subtaskId);
    Object.assign(record, subtaskItemFields({ ...record, ...body }));
    return record;
  });
  res.json(subtask);
}).delete(async (req, res) => {
  await update(draft => {
    const task = find(draft.tasks, req.params.id);
    const record = find(task.subtasks, req.params.subtaskId);
    task.subtasks.splice(task.subtasks.indexOf(record), 1);
  });
  res.sendStatus(204);
});

const completeOrRolloverTask = async (req, res) => {
  const body = req.body == null ? {} : object(req.body);
  if (body.stopRepeating !== undefined && typeof body.stopRepeating !== 'boolean') {
    invalid('Stop repeating must be true or false.');
  }
  const result = await update(draft => {
    const record = find(draft.tasks, req.params.id);
    if (body.stopRepeating) {
      record.recurrence = null;
      record.status = 'Done';
      record.completedAt = new Date().toISOString();
      return { task: record, rolledOver: false, nextDate: null };
    }
    if (record.recurrence?.enabled) {
      const nextDate = applyTaskRollover(record, body.completedDate);
      return { task: record, rolledOver: true, nextDate };
    }
    record.status = 'Done';
    record.completedAt = new Date().toISOString();
    return { task: record, rolledOver: false, nextDate: null };
  });
  res.json(result);
};
app.post('/api/tasks/:id/complete', completeOrRolloverTask);
app.post('/api/tasks/:id/rollover', completeOrRolloverTask);

const stopTaskRecurrence = async (req, res) => {
  const body = req.body == null ? {} : object(req.body);
  if (body.markDone !== undefined && typeof body.markDone !== 'boolean') {
    invalid('Mark done must be true or false.');
  }
  const task = await update(draft => {
    const record = find(draft.tasks, req.params.id);
    record.recurrence = null;
    if (body.markDone) record.status = 'Done';
    return record;
  });
  res.json(task);
};
app.delete('/api/tasks/:id/recurrence', stopTaskRecurrence);
app.post('/api/tasks/:id/stop-recurrence', stopTaskRecurrence);

async function detectImageMime(file) {
  const handle = await open(file, 'r');
  const bytes = Buffer.alloc(12);
  try {
    await handle.read(bytes);
  } finally {
    await handle.close();
  }
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (/^GIF8[79]a/.test(bytes.toString('ascii'))) return 'image/gif';
  if (/^RIFF....WEBP/s.test(bytes.toString('latin1'))) return 'image/webp';
  return null;
}

app.get('/api/subjects/:id/cover', async (req, res, next) => {
  const subject = find(workspace.subjects, req.params.id);
  if (!isUploadedCover(subject.coverImage)) throw new RequestError(404, 'This subject has no uploaded cover image.');
  const file = uploadPath(subject.coverImage);
  await regularFile(file);
  const mime = await detectImageMime(file);
  if (!mime) throw new RequestError(404, 'The cover image is invalid.');
  res.set('Content-Security-Policy', "sandbox; default-src 'none'; frame-ancestors 'none'");
  res.set('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Type', mime);
  res.sendFile(subject.coverImage, { root: uploadDir, cacheControl: false }, error => {
    if (!error || error.code === 'ECONNABORTED') return;
    next(error);
  });
});

app.post('/api/subjects/:id/cover', parseUpload, async (req, res) => {
  const file = req.file;
  const subject = await update(async (draft, addedFiles) => {
    const record = find(draft.subjects, req.params.id);
    if (file) {
      addedFiles.push(file.path);
      const mime = await detectImageMime(file.path);
      if (!mime) invalid('Upload a PNG, JPEG, GIF, or WebP image for the subject cover.');
      await syncFile(file.path);
      record.coverImage = file.filename;
      return record;
    }
    const body = object(req.body);
    record.coverImage = coverImageField(body.coverImage, { currentCover: record.coverImage });
    return record;
  });
  res.json(subject);
});

app.delete('/api/subjects/:id/cover', async (req, res) => {
  const subject = await update(draft => {
    const record = find(draft.subjects, req.params.id);
    record.coverImage = null;
    return record;
  });
  res.json(subject);
});

async function previewType(file, name) {
  const handle = await open(file, 'r');
  const bytes = Buffer.alloc(12);
  try {
    await handle.read(bytes);
  } finally {
    await handle.close();
  }
  const extension = path.extname(name).toLowerCase();
  if (extension === '.pdf' && bytes.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (extension === '.png' && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (['.jpg', '.jpeg'].includes(extension) && bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (extension === '.gif' && /^GIF8[79]a/.test(bytes.toString('ascii'))) return 'image/gif';
  if (extension === '.webp' && /^RIFF....WEBP/s.test(bytes.toString('latin1'))) return 'image/webp';
  return null;
}

app.get('/api/resources/:id/file', (req, res, next) => {
  const item = find(workspace.resources, req.params.id);
  if (item.type !== 'file') throw new RequestError(404, 'This material has no uploaded file.');
  return sendStoredFile(req, res, next, item);
});
app.get('/api/inbox/:id/file', (req, res, next) => {
  const item = find(workspace.inbox, req.params.id);
  if (item.type !== 'file') throw new RequestError(404, 'This Inbox entry has no uploaded file.');
  return sendStoredFile(req, res, next, item.fileMeta);
});

async function sendStoredFile(req, res, next, metadata) {
  const file = uploadPath(metadata.storageName);
  const details = await regularFile(file);
  const preview = req.query.download !== '1' && req.query.preview === '1';
  const kind = fileKind(metadata.originalName);
  let inlineType = req.query.download === '1' ? null : await previewType(file, metadata.originalName);
  if (preview && (kind === 'text' || kind === 'markdown')) {
    if (details.size > 1024 * 1024) throw new RequestError(413, 'Text preview supports files up to 1 MB.');
    inlineType = 'text/plain; charset=utf-8';
  }
  if (preview && path.extname(metadata.originalName).toLowerCase() === '.svg') inlineType = 'image/svg+xml';
  if (preview && !inlineType) invalid('This file does not have a supported preview.');
  const embedPdf = preview && inlineType === 'application/pdf';
  if (embedPdf) res.set('X-Frame-Options', 'SAMEORIGIN');
  res.set('Content-Security-Policy', embedPdf ? "default-src 'none'; frame-ancestors 'self'" :
    "sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
  res.attachment(metadata.originalName);
  if (inlineType) res.set('Content-Disposition', res.get('Content-Disposition').replace(/^attachment/, 'inline'));
  res.setHeader('Content-Type', inlineType || 'application/octet-stream');
  res.sendFile(metadata.storageName, { root: uploadDir, cacheControl: false }, error => {
    if (!error || error.code === 'ECONNABORTED') return;
    if (!res.headersSent) {
      res.removeHeader('Content-Disposition');
      res.removeHeader('Content-Type');
    }
    next(error);
  });
}

app.get('/api/settings', (_req, res) => res.json(workspace.settings));
const editSettings = async (req, res) => {
  const settings = await update(draft => {
    const previous = req.method === 'PATCH' ? draft.settings : defaultSettings();
    const body = object(req.body);
    const ambientVolumes = body.ambientVolumes !== undefined
      ? { ...defaultAmbientVolumes(), ...previous.ambientVolumes, ...object(body.ambientVolumes) }
      : previous.ambientVolumes;
    const studyGoals = body.studyGoals !== undefined
      ? { ...defaultStudyGoals(), ...previous.studyGoals, ...object(body.studyGoals) }
      : previous.studyGoals;
    let themePreset = previous.themePreset ?? presetForLegacyTheme(previous.theme);
    let theme = previous.theme ?? themeModeForPreset(themePreset);
    if (body.themePreset !== undefined) {
      themePreset = choice(body.themePreset, themePresets, 'theme preset');
      theme = themeModeForPreset(themePreset);
    } else if (body.theme !== undefined) {
      theme = choice(body.theme, ['light', 'dark'], 'theme');
      if (theme === 'light') themePreset = 'warm-paper';
      else if (!isDarkThemePreset(themePreset)) themePreset = 'notion-dark';
    }
    draft.settings = settingsFields({ ...previous, ...body, theme, themePreset, ambientVolumes, studyGoals });
    return draft.settings;
  });
  res.json(settings);
};
app.route('/api/settings').post(editSettings).patch(editSettings).put(editSettings).delete(async (_req, res) => {
  await update(draft => { draft.settings = defaultSettings(); });
  res.sendStatus(204);
});
app.patch('/api/settings/capacity', async (req, res) => {
  const body = object(req.body);
  const settings = await update(draft => {
    const dailyCapacityMinutes = wholeNumber(body.dailyCapacityMinutes, 1, 1440, 'Daily capacity minutes');
    draft.settings = settingsFields({ ...draft.settings, dailyCapacityMinutes });
    return draft.settings;
  });
  res.json(settings);
});
app.patch('/api/settings/goals', async (req, res) => {
  const body = object(req.body);
  const settings = await update(draft => {
    const studyGoals = studyGoalsFields({ ...defaultStudyGoals(), ...draft.settings.studyGoals, ...body });
    draft.settings = settingsFields({ ...draft.settings, studyGoals });
    return draft.settings;
  });
  res.json(settings);
});

app.get('/api/export', async (_req, res) => {
  const backup = await queue(async () => {
    let total = 0;
    async function exportFile(metadata) {
      const file = uploadPath(metadata.storageName);
      total += (await regularFile(file)).size;
      if (total > maxBackupFiles) {
        throw new RequestError(413, 'This workspace exceeds the 96 MB upload limit for JSON backups. Copy the data folder to create a backup.');
      }
      const { storageName, ...fields } = metadata;
      return { ...fields, fileData: (await readFile(file)).toString('base64') };
    }
    const withCover = async item => {
      if (!isUploadedCover(item.coverImage)) return item;
      const file = uploadPath(item.coverImage);
      total += (await regularFile(file)).size;
      if (total > maxBackupFiles) {
        throw new RequestError(413, 'This workspace exceeds the 96 MB upload limit for JSON backups. Copy the data folder to create a backup.');
      }
      return { ...item, coverImageData: (await readFile(file)).toString('base64') };
    };
    const subjects = [];
    for (const item of workspace.subjects) subjects.push(await withCover(item));
    const resources = [];
    for (const item of workspace.resources) resources.push(item.type === 'file' ? await exportFile(item) : item);
    const inbox = [];
    for (const item of workspace.inbox) inbox.push(item.type === 'file' ? { ...item, fileMeta: await exportFile(item.fileMeta) } : item);
    // Trashed items travel with the backup, including the bytes of their uploaded files.
    const trash = [];
    for (const entry of workspace.trash) {
      const payload = structuredClone(entry.payload);
      if (payload.subject) payload.subject = await withCover(payload.subject);
      if (payload.resources) {
        payload.resources = await Promise.all(payload.resources.map(item => item.type === 'file' ? exportFile(item) : item));
      }
      if (payload.resource?.type === 'file') payload.resource = await exportFile(payload.resource);
      if (payload.item?.type === 'file') payload.item.fileMeta = await exportFile(payload.item.fileMeta);
      trash.push({ ...entry, payload });
    }
    const { retiredStudyTargets, ...fields } = workspace;
    return { ...fields, subjects, resources, inbox, trash };
  });
  res.attachment('study-desk-backup.json').json(backup);
});

function uniqueRecords(input, label, fields) {
  if (!Array.isArray(input)) invalid(label + ' must be a list.');
  const ids = new Set();
  return input.map(value => {
    const item = object(value);
    const id = identifier(item.id, label + ' ID');
    if (ids.has(id)) invalid('Duplicate ID in ' + label.toLowerCase() + '.');
    ids.add(id);
    return { id, ...fields(item) };
  });
}

function importRecords(input, label, fields) {
  return uniqueRecords(input, label, item => ({ ...fields(item), createdAt: timestamp(item.createdAt) }));
}

// Validates a trash entry from a backup. References are checked loosely: the entry's own
// subject/task are treated as existing, and the live workspace is re-checked on restore.
function trashEntryFields(input, { restoreFile, subjectRecord }) {
  const itemType = choice(input.itemType, trashItemTypes, 'trash item type');
  if (typeof input.deletedAt !== 'string' || Number.isNaN(Date.parse(input.deletedAt))) invalid('Invalid trash deletion date.');
  const originalParentId = input.originalParentId == null || input.originalParentId === ''
    ? null
    : identifier(input.originalParentId, 'trash parent');
  const source = object(input.payload);
  const list = (value, label) => {
    if (value == null) return [];
    if (!Array.isArray(value)) invalid(label + ' must be a list.');
    return value;
  };
  const record = (value, fields) => {
    const item = object(value);
    return { id: identifier(item.id, 'item ID'), ...fields(item), createdAt: timestamp(item.createdAt) };
  };
  const scope = (item, tasks = []) => ({
    subjects: [{ id: item.subjectId }],
    tasks: item.taskId ? [{ id: item.taskId, subjectId: item.subjectId }, ...tasks] : tasks,
    resources: [],
  });
  const taskRecord = item => record(item, fields => ({
    ...taskFields(fields, scope(fields)),
    ...(fields.completedAt ? { completedAt: timestamp(fields.completedAt) } : {}),
  }));
  const resourceRecord = item => record(item, fields => {
    const type = choice(fields.type, ['link', 'file'], 'resource type');
    const clean = resourceFields(fields, scope(fields), type);
    return type === 'file' ? Object.assign(restoreFile(fields), clean) : clean;
  });
  const reviewRecord = item => {
    const fields = object(item);
    return { id: identifier(fields.id, 'review item ID'), ...reviewQueueFields(fields, scope(fields), { strictRef: false }) };
  };
  const planning = (value, subjects, tasks) => {
    const plan = object(value ?? {});
    const workspace = { subjects, tasks, resources: [] };
    const date = entry => {
      const result = calendarDate(entry.date, 'trash plan date');
      if (!result) invalid('Invalid trash plan date.');
      return result;
    };
    return {
      timeBlocks: list(plan.timeBlocks, 'Trashed time blocks').map(value => {
        const entry = object(value);
        const block = object(entry.block);
        return { date: date(entry), block: { id: identifier(block.id, 'time block ID'), ...timeBlockFields(block, workspace, { strict: false }) } };
      }),
      topThree: list(plan.topThree, 'Trashed priorities').map(value => {
        const entry = object(value);
        return { date: date(entry), taskId: identifier(entry.taskId, 'priority task ID') };
      }),
      roadmapOrder: list(plan.roadmapOrder, 'Trashed roadmap order').map(value => {
        const entry = object(value);
        return { id: identifier(entry.id, 'roadmap task'), index: wholeNumber(entry.index, 0, 1000000, 'Roadmap position') };
      }),
    };
  };
  const index = wholeNumber(source.index ?? 0, 0, 1000000, 'Trash position');
  let payload;
  if (itemType === 'subject') {
    const subject = record(source.subject, subjectRecord);
    const tasks = list(source.tasks, 'Trashed tasks').map(taskRecord);
    payload = {
      subject,
      index,
      tasks,
      resources: list(source.resources, 'Trashed materials').map(resourceRecord),
      reviewQueue: list(source.reviewQueue, 'Trashed review items').map(reviewRecord),
      milestoneIds: list(source.milestoneIds, 'Trashed milestones').map(id => identifier(id, 'milestone ID')),
      planning: planning(source.planning, [subject], tasks),
    };
  } else if (itemType === 'task') {
    const task = taskRecord(source.task);
    payload = {
      task,
      index,
      resources: list(source.resources, 'Trashed materials').map(resourceRecord),
      reviewQueue: list(source.reviewQueue, 'Trashed review items').map(reviewRecord),
      planning: planning(source.planning, [{ id: task.subjectId }], [task]),
    };
  } else if (itemType === 'inbox') {
    const item = record(source.item, fields => {
      const type = choice(fields.type, ['note', 'link', 'file'], 'Inbox type');
      const clean = inboxFields(fields, type);
      if (type === 'file') clean.fileMeta = restoreFile(object(fields.fileMeta));
      return clean;
    });
    payload = { item, index };
  } else {
    const resource = resourceRecord(source.resource);
    if (resource.type !== itemType) invalid('Trashed material type does not match its entry.');
    payload = { resource, index, reviewQueue: list(source.reviewQueue, 'Trashed review items').map(reviewRecord) };
  }
  return {
    itemType,
    ...(originalParentId ? { originalParentId } : {}),
    payload,
    deletedAt: new Date(input.deletedAt).toISOString(),
  };
}

async function restoreWorkspace(input, draft, addedFiles, snapshotName) {
  if (input.version !== version) invalid('This backup version is unsupported.');
  const fileSources = new Map();
  function restoreFile(source) {
    const metadata = { originalName: fileName(source.originalName), storageName: randomUUID() };
    fileSources.set(metadata.storageName, source);
    return metadata;
  }
  const rawSettings = object(snapshotName ? input.settings ?? {} : input.settings);
  const restoredPreset = rawSettings.themePreset ?? presetForLegacyTheme(rawSettings.theme ?? 'light');
  const subjectRecord = item => {
    const fields = subjectFields(item, null, { allowUploaded: true });
    if (typeof item.coverImageData === 'string' || isUploadedCover(item.coverImage)) {
      const nextStorage = randomUUID();
      fileSources.set(nextStorage, {
        storageName: item.coverImage,
        fileData: item.coverImageData,
        originalName: 'cover.img',
      });
      fields.coverImage = nextStorage;
    }
    return fields;
  };
  const restored = {
    version,
    subjects: importRecords(input.subjects, 'Subjects', subjectRecord),
    settings: settingsFields({
      ...defaultSettings(),
      ...rawSettings,
      theme: rawSettings.theme ?? themeModeForPreset(restoredPreset),
      themePreset: restoredPreset,
    }),
  };
  restored.tasks = importRecords(input.tasks, 'Tasks', item => ({
    ...taskFields(item, restored),
    ...(item.completedAt ? { completedAt: timestamp(item.completedAt) } : {}),
  }));
  restored.dailyPlans = dailyPlansMapFields(input.dailyPlans ?? {}, restored);
  restored.milestones = uniqueRecords(input.milestones ?? [], 'Milestones', item =>
    milestoneFields(item, restored, { strict: false }));
  restored.templates = input.templates === undefined
    ? starterTemplates()
    : uniqueRecords(input.templates, 'Templates', templateFields);
  restored.parkingLot = importRecords(input.parkingLot ?? [], 'Parking lot', parkingLotFields);
  restored.roadmapOrder = input.roadmapOrder ?? [];
  roadmapIds(restored.roadmapOrder, restored.tasks);
  const focus = { ...defaultFocus(), ...object(input.focus ?? {}) };
  restored.focus = {
    ...focusPreferences(focus),
    playlist: uniqueRecords(focus.playlist, 'Playlist', videoFields),
    quotes: uniqueRecords(focus.quotes, 'Quotes', quoteFields),
  };
  restored.studySessions = uniqueRecords(input.studySessions ?? [], 'Study sessions', sessionFields);
  restored.resources = importRecords(input.resources, 'Resources', item => {
    const type = choice(item.type, ['link', 'file'], 'resource type');
    const fields = resourceFields(item, restored, type);
    if (type === 'link') return fields;
    const metadata = restoreFile(item);
    return Object.assign(metadata, fields);
  });
  restored.reviewQueue = uniqueRecords(input.reviewQueue ?? [], 'Review queue', item =>
    reviewQueueFields(item, restored, { strictRef: false }));
  const weeklyInput = input.weeklyReviews ?? [];
  if (!Array.isArray(weeklyInput)) invalid('Weekly reviews must be a list.');
  const seenWeeks = new Set();
  restored.weeklyReviews = weeklyInput.map(entry => {
    const record = weeklyReviewFields(entry);
    if (seenWeeks.has(record.weekKey)) invalid('Duplicate week in weekly reviews.');
    seenWeeks.add(record.weekKey);
    return record;
  });
  restored.inbox = importRecords(input.inbox ?? [], 'Inbox', item => {
    const type = choice(item.type, ['note', 'link', 'file'], 'Inbox type');
    const fields = inboxFields(item, type);
    if (type === 'file') fields.fileMeta = restoreFile(object(item.fileMeta));
    return fields;
  });
  restored.trash = uniqueRecords(input.trash ?? [], 'Trash', item =>
    trashEntryFields(item, { restoreFile, subjectRecord }));
  let total = 0;
  for (const metadata of storedFiles(restored)) {
    const source = fileSources.get(metadata.storageName);
    const destination = uploadPath(metadata.storageName);
    let bytes;
    let original;
    if (!snapshotName && typeof source.fileData === 'string') {
      bytes = Buffer.from(source.fileData, 'base64');
      if (bytes.length > maxFileSize || bytes.toString('base64') !== source.fileData) {
        invalid('Invalid attachment data for ' + metadata.originalName + '.');
      }
      metadata.size = bytes.length;
    } else {
      // A copy of workspace.json can also be imported when its uploads exist locally.
      original = uploadPath(source.storageName);
      if (snapshotName) original = await backups.attachment(snapshotName, original);
      metadata.size = (await regularFile(original)).size;
      if (snapshotName && source.size != null && source.size !== metadata.size) invalid('Attachment size mismatch for ' + metadata.originalName + '.');
      if (metadata.size > maxFileSize) invalid('Attachment exceeds 25 MB.');
    }
    total += metadata.size;
    if (!snapshotName && total > maxBackupFiles) throw new RequestError(413, 'JSON backups support up to 96 MB of uploaded files.');
    addedFiles.push(destination);
    if (bytes) {
      await writeFile(destination, bytes, { flag: 'wx', mode: 0o600, flush: true });
    } else {
      await copyFile(original, destination, constants.COPYFILE_EXCL);
      await syncFile(destination);
    }
  }
  const retired = snapshotName ? input.retiredStudyTargets ?? [] : [];
  if (!Array.isArray(retired)) invalid('Invalid retired study targets.');
  const retiredStudyTargets = retired.map(item => ({
    subjectId: identifier(object(item).subjectId, 'subject'),
    taskId: item.taskId == null ? null : identifier(item.taskId, 'task'),
  }));
  Object.assign(draft, restored, { workspaceId: randomUUID(), retiredStudyTargets });
  return draft;
}

app.use('/api', (_req, _res, next) => next(new RequestError(404, 'API endpoint not found.')));
for (const [route, file] of Object.entries({
  '/vendor/marked.js': 'marked/lib/marked.esm.js',
  '/vendor/purify.js': 'dompurify/dist/purify.es.mjs',
  '/vendor/highlight.js': '@highlightjs/cdn-assets/es/highlight.min.js',
  '/vendor/katex/katex.mjs': 'katex/dist/katex.mjs',
  '/vendor/katex/katex.min.css': 'katex/dist/katex.min.css',
})) {
  app.get(route, (_req, res) => res.sendFile(path.join(root, 'node_modules', file)));
}
app.use('/vendor/katex/fonts', express.static(path.join(root, 'node_modules/katex/dist/fonts')));
app.use(express.static(path.join(root, 'public')));
app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError) {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    return res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'Files must be 25 MB or smaller.' : 'The upload form is invalid.' });
  }
  const status = error.status ?? (error.code === 'ENOENT' ? 404 : 500);
  if (status >= 500) console.error(error);
  const message = {
    'entity.parse.failed': 'The request contains invalid JSON.',
    'entity.too.large': 'The request is too large.',
    ENOENT: 'The requested file is missing.',
  }[error.type ?? error.code] ?? (status >= 500 ? 'Study Desk could not complete this request.' : error.message);
  res.status(status).json({ error: message, ...(error.reason ? { code: error.reason } : {}) });
});

const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, '127.0.0.1', () => {
  console.log('Study Desk is ready at http://127.0.0.1:' + server.address().port);
});
