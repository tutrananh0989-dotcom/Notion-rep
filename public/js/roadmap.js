import { quickTaskForm } from './forms.js';
import { taskViewSwitcher } from './kanban.js';
import { taskDailyMinutes, taskTouchesDay } from './planner.js';
import { sequenceTasks } from './roadmap-order.js';
import { durationLabel } from './study.js';
import { stopRecurrenceButton, subtaskManager, subtaskProgressPill, workloadRadar } from './today.js';
import {
  action, colors, dateKey, empty, formatDay, html, icon, iconAction, option,
  priorityBadge, recurrenceBadge, statusBadge, subjectMark,
} from './ui.js';
import { pageHeading, taskCheckbox } from './views.js';

export function roadmapTasks(data, subjectId, manual) {
  const active = data.tasks.filter(task => task.status !== 'Done' && (!subjectId || task.subjectId === subjectId));
  return sequenceTasks(active, manual ? data.roadmapOrder : []);
}

function segments(label, name, current, items) {
  return '<div class="segmented" role="group" aria-label="' + label + '">' + items.map(([value, text]) =>
    '<button type="button" data-action="' + name + '" data-id="' + value + '" aria-pressed="' +
    (current === value) + '">' + text + '</button>').join('') + '</div>';
}

function subjectBadge(subject) {
  const color = Object.hasOwn(colors, subject.color) ? subject.color : 'gray';
  return '<span class="badge roadmap-subject tone-' + color + '">' + subjectMark(subject, 'tiny-mark') +
    '<span>' + html(subject.name) + '</span></span>';
}

function dateRange(task) {
  const { startDate, deadline } = task;
  if (startDate && deadline) return formatDay(startDate) + ' – ' + formatDay(deadline);
  if (startDate) return 'Starts ' + formatDay(startDate);
  if (deadline) return 'Due ' + formatDay(deadline);
  return 'No dates';
}

function dueBadge(deadline, today) {
  if (!deadline) return '';
  const [tone, label] = deadline < today ? ['roadmap-overdue', 'Overdue'] :
    deadline === today ? ['priority-medium', 'Due Today'] : ['roadmap-upcoming', 'Upcoming'];
  return '<span class="badge ' + tone + '"><span class="badge-dot"></span>' + label + '</span>';
}

function taskButton(task, style = 'roadmap-open') {
  return '<button type="button" class="' + style + '" data-action="open-roadmap-task" data-id="' + html(task.id) + '">' +
    html(task.title) + '</button>';
}

function moveControls(task, index, count, manual) {
  if (!manual || count < 2) return '';
  return '<div class="roadmap-move"><span class="roadmap-grip" draggable="true" title="Drag to reorder" aria-hidden="true">' +
    icon('grip-vertical') + '</span>' +
    (index ? iconAction('Move up ' + task.title, 'roadmap-move-up', 'chevron-up', task.id) : '') +
    (index < count - 1 ? iconAction('Move down ' + task.title, 'roadmap-move-down', 'chevron-down', task.id) : '') + '</div>';
}

function timeline(tasks, subjects, counts, today, manual, state) {
  return '<ol class="roadmap-steps" role="list" aria-label="Roadmap steps">' + tasks.map((task, index) => {
    const { links, files } = counts.get(task.id) ?? { links: 0, files: 0 };
    const attachmentLabel = links + (links === 1 ? ' link' : ' links') + ', ' + files + (files === 1 ? ' file' : ' files');
    const expanded = Boolean(state.expandedSubtasks?.has(task.id));
    const share = state.selectedDay ? taskDailyMinutes(task, state.selectedDay) : null;
    const durationChip = state.selectedDay
      ? (share ? '<span>' + icon('clock') + durationLabel(share) + '/day</span>' : '')
      : (task.estimatedMinutes ? '<span>' + icon('clock') + durationLabel(task.estimatedMinutes) + '</span>' : '');
    return '<li class="roadmap-step" data-roadmap-row="' + html(task.id) + '"><span class="roadmap-step-number" aria-hidden="true">' +
      (index + 1) + '</span><article class="roadmap-card roadmap-card-stack"><div class="roadmap-card-row"><div class="roadmap-card-copy"><div class="roadmap-card-title">' +
      '<h2><span class="sr-only">Step ' + (index + 1) + '. </span>' + taskButton(task) + '</h2>' +
      dueBadge(task.deadline, today) + recurrenceBadge(task, true) +
      '</div><div class="roadmap-meta">' + subjectBadge(subjects.get(task.subjectId)) +
      '<span>' + icon('calendar-days') + html(dateRange(task)) + '</span>' + durationChip + priorityBadge(task.priority) +
      '<span title="' + attachmentLabel + '">' + icon('paperclip') + '<span class="sr-only">Attachments, </span>' +
      attachmentLabel + '</span>' + subtaskProgressPill(task, expanded) +
      '</div></div><div class="roadmap-card-actions"><label class="roadmap-status">' +
      taskCheckbox(task) + statusBadge(task.status) + '</label>' +
      moveControls(task, index, tasks.length, manual && !state.selectedDay) + '</div></div>' +
      (expanded ? subtaskManager(task, state) : '') + '</article></li>';
  }).join('') + '</ol>';
}

const dayMs = 86400000;
const dayIndex = value => Date.parse(value) / dayMs;
const weekLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const monthLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', year: 'numeric' });

function periodStart(day, weekly) {
  const date = new Date(day * dayMs);
  if (weekly) date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  else date.setUTCDate(1);
  return +date / dayMs;
}

function nextPeriod(day, count, weekly) {
  if (weekly) return day + 7 * count;
  const date = new Date(day * dayMs);
  date.setUTCMonth(date.getUTCMonth() + count);
  return +date / dayMs;
}

function chartRange(tasks, today, weekly) {
  let from = Infinity;
  let to = -Infinity;
  for (const task of tasks) {
    const start = task.startDate || task.deadline;
    if (!start) continue;
    from = Math.min(from, dayIndex(start));
    to = Math.max(to, dayIndex(task.deadline || start));
  }
  if (from === Infinity) from = to = today;
  const first = periodStart(from, weekly);
  const last = periodStart(to, weekly);
  const firstDate = new Date(first * dayMs);
  const lastDate = new Date(last * dayMs);
  const months = (lastDate.getUTCFullYear() - firstDate.getUTCFullYear()) * 12 + lastDate.getUTCMonth() - firstDate.getUTCMonth();
  const periods = weekly ? Math.max(6, (last - first) / 7 + 1) : Math.max(4, months + 1);
  const span = nextPeriod(first, periods, weekly) - first;
  const stride = Math.ceil(periods / 96);
  const width = Math.min(periods, 96) * (weekly ? 112 : 154);
  return { first, periods, span, stride, width };
}

function gantt(tasks, subjects, today, state) {
  const weekly = state.scale === 'week';
  const { first, periods, span, stride, width } = chartRange(tasks, dayIndex(today), weekly);
  const offset = day => 100 * (day - first) / span + '%';
  let grid = '';
  for (let i = 0; i < periods; i += stride) {
    const day = nextPeriod(first, i, weekly);
    const date = new Date(day * dayMs);
    grid += '<div class="roadmap-gantt-tick" style="left:' + offset(day) + '"><span title="' + html(monthLabel.format(date)) +
      '">' + html((weekly ? weekLabel : monthLabel).format(date)) + '</span></div>';
  }
  const current = dayIndex(today);
  if (current >= first && current < first + span) {
    grid += '<div class="roadmap-gantt-today" style="left:' + offset(current) + '"><span title="Today, ' +
      html(formatDay(today)) + '" aria-label="Today"></span></div>';
  }
  const rows = tasks.map((task, index) => {
    const subject = subjects.get(task.subjectId);
    const start = task.startDate || task.deadline;
    const length = start ? dayIndex(task.deadline || start) - dayIndex(start) + 1 : 0;
    const range = dateRange(task);
    const bar = length ? '<button type="button" class="roadmap-bar tone-' + html(subject.color) +
      '" id="roadmap-bar-' + html(task.id) + '" style="--bar-start:' + offset(dayIndex(start)) +
      ';--bar-width:' + (100 * length / span) + '%" data-action="open-roadmap-task" data-id="' + html(task.id) +
      '" title="' + html(task.title + ' · ' + range) + '" aria-label="' + html(task.title + ', ' + range) + '"></button>' :
      '<span class="roadmap-no-dates">No dates</span>';
    return '<div class="roadmap-gantt-row" data-roadmap-row="' + html(task.id) + '"><div class="roadmap-gantt-label">' +
      taskCheckbox(task) + '<div class="roadmap-gantt-copy">' + taskButton(task, 'roadmap-gantt-title') +
      '<div class="roadmap-gantt-meta">' + subjectBadge(subject) + dueBadge(task.deadline, today) +
      recurrenceBadge(task, true) + subtaskProgressPill(task, false, { allowEmpty: false }) + '</div></div>' +
      moveControls(task, index, tasks.length, state.mode === 'manual' && !state.selectedDay) +
      '</div><div class="roadmap-gantt-track">' + bar + '</div></div>';
  }).join('');
  return '<div id="roadmap-gantt" class="roadmap-gantt" role="region" aria-label="' + (weekly ? 'Weekly' : 'Monthly') +
    ' Gantt chart" tabindex="0" data-scroll-key="' + html(state.subjectId + '/' + state.scale) +
    '"><div class="roadmap-gantt-inner" style="--gantt-width:' + width + 'px"><div class="roadmap-gantt-grid">' + grid +
    '</div><div class="roadmap-gantt-row roadmap-gantt-header"><div class="roadmap-gantt-label">Task</div></div>' + rows + '</div></div>';
}

export function roadmapContent(data, state, { fixedSubjectId = '', switcher = '', showAddButton = false } = {}) {
  const effectiveSubjectId = fixedSubjectId || state.subjectId || '';
  const scopedState = { ...state, subjectId: effectiveSubjectId };
  const subjectSelector = fixedSubjectId
    ? ''
    : '<div class="filter-select"><select id="roadmap-subject" aria-label="Roadmap subject">' +
        option('', 'All subjects', effectiveSubjectId) +
        data.subjects.map(subject => option(subject.id, subject.name, effectiveSubjectId)).join('') +
      '</select></div>';
  const addBtn = showAddButton
    ? '<div class="task-tools-action">' + action('New task', 'new-task', { glyph: 'plus', style: 'primary', id: fixedSubjectId || undefined }) + '</div>'
    : '';
  const toolbar = '<div class="roadmap-tools">' +
    switcher +
    subjectSelector +
    segments('Roadmap order', 'roadmap-mode', scopedState.mode, [['auto', 'Auto-sequenced'], ['manual', 'Manual']]) +
    '<div class="roadmap-layout">' + segments('Roadmap view', 'roadmap-view', scopedState.view, [['timeline', 'Timeline'], ['gantt', 'Gantt']]) + '</div>' +
    addBtn +
  '</div>';
  const allActiveTasks = roadmapTasks(data, effectiveSubjectId, scopedState.mode === 'manual');
  const radar = workloadRadar(data, {
    selectedDay: scopedState.selectedDay,
    editingCapacity: scopedState.editingCapacity,
    subjectId: effectiveSubjectId,
    compact: Boolean(fixedSubjectId),
  });
  const tasks = scopedState.selectedDay
    ? allActiveTasks.filter(task => taskTouchesDay(task, scopedState.selectedDay))
    : allActiveTasks;
  const form = scopedState.adding ? quickTaskForm(data.subjects, effectiveSubjectId) : '';
  if (!allActiveTasks.length) return radar + toolbar + form + empty('route', 'No active tasks', 'New, in-progress, and review tasks appear here.');
  if (!tasks.length) {
    return radar + toolbar + form + empty('calendar-days', 'No tasks scheduled on ' + formatDay(scopedState.selectedDay),
      'Choose another day on the Workload Radar or clear the day filter.',
      action('Clear day filter', 'radar-clear-day'));
  }

  const subjects = new Map(data.subjects.map(subject => [subject.id, subject]));
  const today = dateKey();
  const help = scopedState.mode === 'manual' && !scopedState.selectedDay && tasks.length > 1 ? 'Drag a task or use its move buttons to reorder.' : '';
  const ganttView = scopedState.view === 'gantt';
  const subbar = help || ganttView ? '<div class="roadmap-subbar"><p>' + help + '</p>' +
    (ganttView ? segments('Gantt scale', 'roadmap-scale', scopedState.scale, [['week', 'Weekly'], ['month', 'Monthly']]) : '') + '</div>' : '';
  if (ganttView) return radar + toolbar + form + subbar + gantt(tasks, subjects, today, scopedState);

  const counts = new Map();
  for (const item of data.resources) {
    if (!item.taskId) continue;
    const count = counts.get(item.taskId) ?? { links: 0, files: 0 };
    count[item.type === 'file' ? 'files' : 'links']++;
    counts.set(item.taskId, count);
  }
  return radar + toolbar + form + subbar + timeline(tasks, subjects, counts, today, scopedState.mode === 'manual', scopedState);
}

export function roadmapPage(data, state) {
  const hasSubjects = data.subjects.length > 0;
  const add = hasSubjects ? action('New task', 'roadmap-add', { glyph: 'plus', style: 'primary' }) : '';
  const exportCalendar = hasSubjects
    ? action('Export Calendar (.ics)', 'export-calendar', {
        glyph: 'calendar-days', id: state.subjectId || undefined,
        title: 'Download task deadlines and time blocks as an .ics file for Google or Apple Calendar',
      })
    : '';
  const header = pageHeading('Roadmap', 'Plan active tasks across your subjects.', {
    art: '<span class="page-icon tone-sage">' + icon('route') + '</span>',
    controls: hasSubjects ? '<div class="page-heading-actions">' + exportCalendar + add + '</div>' : '',
  });
  if (!hasSubjects) return header + empty('book-open', 'Create a subject first', 'Each task belongs to a subject.',
    action('New subject', 'new-subject', { glyph: 'plus', style: 'primary' }));

  return header + roadmapContent(data, state, {
    switcher: taskViewSwitcher('roadmap', 'standalone-roadmap'),
  });
}

export function roadmapDrawerMeta(task) {
  return statusBadge(task.status) + priorityBadge(task.priority) +
    '<span>' + icon('calendar-days') + html(dateRange(task)) + '</span>' +
    (task.estimatedMinutes ? '<span>' + icon('clock') + durationLabel(task.estimatedMinutes) + '</span>' : '') +
    recurrenceBadge(task) + stopRecurrenceButton(task, true);
}

export function roadmapDrawer(task, subject) {
  return '<div class="roadmap-drawer-content"><header class="roadmap-drawer-header">' + subjectBadge(subject) +
    '<div class="roadmap-drawer-tools">' +
    '<button type="button" class="button compact-btn" data-action="start-focus" data-id="' + html(task.id) + '">' +
    icon('play') + '<span>Start Focus</span></button>' +
    iconAction('Edit task', 'edit-task', 'pencil', task.id) +
    '<button type="button" class="icon-button" data-action="close-roadmap-task" aria-label="Close task details" autofocus>' +
    icon('x') + '</button></div></header><h2 id="roadmap-drawer-title">' + html(task.title) + '</h2>' +
    '<div id="roadmap-drawer-meta" class="roadmap-meta roadmap-drawer-meta">' + roadmapDrawerMeta(task) + '</div>' +
    '<div id="roadmap-subtasks" class="roadmap-drawer-subtasks"></div>' +
    '<form id="roadmap-notes" class="roadmap-notes field"><label for="roadmap-task-notes">Notes</label>' +
    '<textarea id="roadmap-task-notes" name="notes" maxlength="100000" rows="7" placeholder="Add notes or a checklist">' +
    html(task.notes) + '</textarea><div class="roadmap-form-actions"><p role="status" class="roadmap-notes-feedback"></p>' +
    '<button type="submit" class="button primary">Save notes</button></div></form><div id="roadmap-materials"></div></div>';
}
