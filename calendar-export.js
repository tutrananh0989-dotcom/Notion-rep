import { addDays } from './public/js/planner.js';

// RFC 5545 export of the workspace schedule.
// Times are written as "floating" local times (no Z / TZID), which is how the planner stores
// them: a block at 09:30 stays at 09:30 in whatever time zone the calendar app is using.

const eol = '\r\n';
const domain = 'study-desk.local';
const rfcPriority = { High: 1, Medium: 5, Low: 9 };

// Escapes a TEXT value (RFC 5545 §3.3.11): backslash first, then ; , and line breaks.
export function escapeText(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

// Folds a content line to at most 75 octets (RFC 5545 §3.1) without splitting a UTF-8 character.
export function foldLine(line) {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line;
  const parts = [];
  let current = '';
  let size = 0;
  let limit = 75;
  for (const character of line) {
    const width = Buffer.byteLength(character, 'utf8');
    if (size + width > limit) {
      parts.push(current);
      current = '';
      size = 0;
      limit = 74; // continuation lines start with one space
    }
    current += character;
    size += width;
  }
  parts.push(current);
  return parts.join(eol + ' ');
}

function compactDate(date) {
  return date.replaceAll('-', '');
}

function utcStamp(now) {
  return new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function clock(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return String(hours).padStart(2, '0') + String(minutes).padStart(2, '0') + '00';
}

function localDateTime(date, totalMinutes) {
  // 24:00 is not a valid time of day, so a block ending at midnight ends on the next date.
  if (totalMinutes >= 24 * 60) return compactDate(addDays(date, 1)) + 'T000000';
  return compactDate(date) + 'T' + clock(totalMinutes);
}

function describe(lines) {
  return lines.filter(Boolean).join('\n');
}

function taskDetails(task, subject, extra = []) {
  return describe([
    subject && 'Subject: ' + subject.name,
    'Priority: ' + task.priority,
    'Status: ' + task.status,
    task.deadline && 'Deadline: ' + task.deadline,
    ...extra,
    task.notes && task.notes.trim() && 'Notes: ' + task.notes.trim(),
  ]);
}

function event(fields, stamp) {
  const lines = ['BEGIN:VEVENT', 'UID:' + fields.uid, 'DTSTAMP:' + stamp];
  lines.push(...fields.times, 'SUMMARY:' + escapeText(fields.summary));
  if (fields.description) lines.push('DESCRIPTION:' + escapeText(fields.description));
  if (fields.categories) lines.push('CATEGORIES:' + escapeText(fields.categories));
  if (fields.priority) lines.push('PRIORITY:' + fields.priority);
  lines.push('TRANSP:' + fields.transparency, 'END:VEVENT');
  return lines;
}

export function calendarFilename() {
  return 'workspace-schedule.ics';
}

export function buildCalendar(workspace, { subjectId = '', includeTimeBlocks = false, now = Date.now() } = {}) {
  const stamp = utcStamp(now);
  const subjects = new Map(workspace.subjects.map(subject => [subject.id, subject]));
  const tasks = new Map(workspace.tasks.map(task => [task.id, task]));
  const inScope = id => !subjectId || id === subjectId;

  // Time blocks first, so tasks that are scheduled are exported through their timed events.
  const blocks = [];
  if (includeTimeBlocks) {
    for (const [date, plan] of Object.entries(workspace.dailyPlans ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
      for (const block of plan?.timeBlocks ?? []) {
        const task = block.taskId ? tasks.get(block.taskId) : null;
        const owner = block.subjectId ?? task?.subjectId ?? null;
        if (subjectId && owner !== subjectId) continue;
        blocks.push({ date, block, task, subject: owner ? subjects.get(owner) : null });
      }
    }
  }
  const scheduledTaskIds = new Set(blocks.filter(item => item.task).map(item => item.task.id));

  const events = [];
  for (const task of workspace.tasks) {
    if (task.status === 'Done' || !task.deadline || !inScope(task.subjectId)) continue;
    if (scheduledTaskIds.has(task.id)) continue;
    const subject = subjects.get(task.subjectId);
    events.push(...event({
      uid: 'task-' + task.id + '@' + domain,
      times: [
        'DTSTART;VALUE=DATE:' + compactDate(task.deadline),
        'DTEND;VALUE=DATE:' + compactDate(addDays(task.deadline, 1)),
      ],
      summary: task.title,
      description: taskDetails(task, subject),
      categories: subject?.name,
      priority: rfcPriority[task.priority],
      transparency: 'TRANSPARENT',
    }, stamp));
  }
  for (const { date, block, task, subject } of blocks) {
    const start = Math.round(block.startHour * 60);
    const end = start + block.durationMinutes;
    events.push(...event({
      uid: 'block-' + block.id + '@' + domain,
      times: ['DTSTART:' + localDateTime(date, start), 'DTEND:' + localDateTime(date, end)],
      summary: block.title,
      description: task
        ? taskDetails(task, subject, ['Time block: ' + date])
        : describe([subject && 'Subject: ' + subject.name, 'Time block: ' + date]),
      categories: subject?.name,
      priority: task ? rfcPriority[task.priority] : undefined,
      transparency: 'OPAQUE',
    }, stamp));
  }

  const scope = subjectId && subjects.get(subjectId) ? ' – ' + subjects.get(subjectId).name : '';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Study Desk//Workspace Schedule//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:' + escapeText('Study Desk' + scope),
    ...events,
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join(eol) + eol;
}
