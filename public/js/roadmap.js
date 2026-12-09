import { quickTaskForm } from './forms.js';
import { getLocale, t } from './i18n.js';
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
  if (startDate) return formatDay(startDate);
  if (deadline) return formatDay(deadline);
  return t('tasks.noDates');
}

function dueBadge(deadline, today) {
  if (!deadline) return '';
  const [tone, label] = deadline < today ? ['roadmap-overdue', t('tasks.overdue')] :
    deadline === today ? ['priority-medium', t('tasks.dueToday')] : ['roadmap-upcoming', t('review.upcoming')];
  return '<span class="badge ' + tone + '"><span class="badge-dot"></span>' + html(label) + '</span>';
}

function taskButton(task, style = 'roadmap-open') {
  return '<button type="button" class="' + style + '" data-action="open-roadmap-task" data-id="' + html(task.id) + '">' +
    html(task.title) + '</button>';
}

function moveControls(task, index, count, manual) {
  if (!manual || count < 2) return '';
  return '<div class="roadmap-move"><span class="roadmap-grip" draggable="true" title="' + html(t('roadmap.manualHelp')) + '" aria-hidden="true">' +
    icon('grip-vertical') + '</span>' +
    (index ? iconAction(t('roadmap.moveUp'), 'roadmap-move-up', 'chevron-up', task.id) : '') +
    (index < count - 1 ? iconAction(t('roadmap.moveDown'), 'roadmap-move-down', 'chevron-down', task.id) : '') + '</div>';
}

function timeline(tasks, subjects, counts, today, manual, state) {
  return '<ol class="roadmap-steps" role="list" aria-label="' + html(t('roadmap.title')) + '">' + tasks.map((task, index) => {
    const { links, files } = counts.get(task.id) ?? { links: 0, files: 0 };
    const attachmentLabel = links + ' ' + t('common.links').toLowerCase() + ', ' + files + ' ' + t('common.files').toLowerCase();
    const expanded = Boolean(state.expandedSubtasks?.has(task.id));
    const share = state.selectedDay ? taskDailyMinutes(task, state.selectedDay) : null;
    const durationChip = state.selectedDay
      ? (share ? '<span>' + icon('clock') + html(durationLabel(share)) + '</span>' : '')
      : (task.estimatedMinutes ? '<span>' + icon('clock') + html(durationLabel(task.estimatedMinutes)) + '</span>' : '');
    return '<li class="roadmap-step" data-roadmap-row="' + html(task.id) + '"><span class="roadmap-step-number" aria-hidden="true">' +
      (index + 1) + '</span><article class="roadmap-card roadmap-card-stack"><div class="roadmap-card-row"><div class="roadmap-card-copy"><div class="roadmap-card-title">' +
      '<h2><span class="sr-only">' + (index + 1) + '. </span>' + taskButton(task) + '</h2>' +
      dueBadge(task.deadline, today) + recurrenceBadge(task, true) +
      '</div><div class="roadmap-meta">' + subjectBadge(subjects.get(task.subjectId)) +
      '<span>' + icon('calendar-days') + html(dateRange(task)) + '</span>' + durationChip + priorityBadge(task.priority) +
      '<span title="' + html(attachmentLabel) + '">' + icon('paperclip') + '<span class="sr-only">' + html(t('tasks.attachments')) + ', </span>' +
      html(attachmentLabel) + '</span>' + subtaskProgressPill(task, expanded) +
      '</div></div><div class="roadmap-card-actions"><label class="roadmap-status">' +
      taskCheckbox(task) + statusBadge(task.status) + '</label>' +
      moveControls(task, index, tasks.length, manual && !state.selectedDay) + '</div></div>' +
      (expanded ? subtaskManager(task, state) : '') + '</article></li>';
  }).join('') + '</ol>';
}

const dayMs = 86400000;
const dayIndex = value => Date.parse(value) / dayMs;
const formatWeekTick = date => new Intl.DateTimeFormat(getLocale(), { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(date);
const formatMonthTick = date => new Intl.DateTimeFormat(getLocale(), { timeZone: 'UTC', month: 'short', year: 'numeric' }).format(date);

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
    grid += '<div class="roadmap-gantt-tick" style="left:' + offset(day) + '"><span title="' + html(formatMonthTick(date)) +
      '">' + html(weekly ? formatWeekTick(date) : formatMonthTick(date)) + '</span></div>';
  }
  const current = dayIndex(today);
  if (current >= first && current < first + span) {
    grid += '<div class="roadmap-gantt-today" style="left:' + offset(current) + '"><span title="' + html(t('common.today')) + ', ' +
      html(formatDay(today)) + '" aria-label="' + html(t('common.today')) + '"></span></div>';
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
      '<span class="roadmap-no-dates">' + html(t('tasks.noDates')) + '</span>';
    return '<div class="roadmap-gantt-row" data-roadmap-row="' + html(task.id) + '"><div class="roadmap-gantt-label">' +
      taskCheckbox(task) + '<div class="roadmap-gantt-copy">' + taskButton(task, 'roadmap-gantt-title') +
      '<div class="roadmap-gantt-meta">' + subjectBadge(subject) + dueBadge(task.deadline, today) +
      recurrenceBadge(task, true) + subtaskProgressPill(task, false, { allowEmpty: false }) + '</div></div>' +
      moveControls(task, index, tasks.length, state.mode === 'manual' && !state.selectedDay) +
      '</div><div class="roadmap-gantt-track">' + bar + '</div></div>';
  }).join('');
  return '<div id="roadmap-gantt" class="roadmap-gantt" role="region" aria-label="' + html(weekly ? t('roadmap.ganttWeeklyAria') : t('roadmap.ganttMonthlyAria')) +
    '" tabindex="0" data-scroll-key="' + html(state.subjectId + '/' + state.scale) +
    '"><div class="roadmap-gantt-inner" style="--gantt-width:' + width + 'px"><div class="roadmap-gantt-grid">' + grid +
    '</div><div class="roadmap-gantt-row roadmap-gantt-header"><div class="roadmap-gantt-label">' + html(t('roadmap.ganttTaskCol')) + '</div></div>' + rows + '</div></div>';
}

export function roadmapContent(data, state, { fixedSubjectId = '', switcher = '', showAddButton = false } = {}) {
  const effectiveSubjectId = fixedSubjectId || state.subjectId || '';
  const scopedState = { ...state, subjectId: effectiveSubjectId };
  const subjectSelector = fixedSubjectId
    ? ''
    : '<div class="filter-select"><select id="roadmap-subject" aria-label="' + html(t('roadmap.subjectLabel')) + '">' +
        option('', t('tasks.allSubjects'), effectiveSubjectId) +
        data.subjects.map(subject => option(subject.id, subject.name, effectiveSubjectId)).join('') +
      '</select></div>';
  const addBtn = showAddButton
    ? '<div class="task-tools-action">' + action(t('common.newTask'), 'new-task', { glyph: 'plus', style: 'primary', id: fixedSubjectId || undefined }) + '</div>'
    : '';
  const toolbar = '<div class="roadmap-tools">' +
    switcher +
    subjectSelector +
    segments(t('roadmap.orderLabel'), 'roadmap-mode', scopedState.mode, [['auto', t('roadmap.autoSequenced')], ['manual', t('roadmap.manual')]]) +
    '<div class="roadmap-layout">' + segments(t('roadmap.viewLabel'), 'roadmap-view', scopedState.view, [['timeline', t('roadmap.timeline')], ['gantt', t('roadmap.gantt')]]) + '</div>' +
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
  if (!allActiveTasks.length) return radar + toolbar + form + empty('route', t('roadmap.noActiveTitle'), t('roadmap.noActiveDesc'));
  if (!tasks.length) {
    return radar + toolbar + form + empty('calendar-days', t('today.noTasksOnDay', { day: formatDay(scopedState.selectedDay) }),
      t('roadmap.noTasksOnDayDesc'),
      action(t('radar.clearDayFilter'), 'radar-clear-day'));
  }

  const subjects = new Map(data.subjects.map(subject => [subject.id, subject]));
  const today = dateKey();
  const help = scopedState.mode === 'manual' && !scopedState.selectedDay && tasks.length > 1 ? t('roadmap.manualHelp') : '';
  const ganttView = scopedState.view === 'gantt';
  const subbar = help || ganttView ? '<div class="roadmap-subbar"><p>' + html(help) + '</p>' +
    (ganttView ? segments(t('roadmap.scaleLabel'), 'roadmap-scale', scopedState.scale, [['week', t('roadmap.weekly')], ['month', t('roadmap.monthly')]]) : '') + '</div>' : '';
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
  const add = hasSubjects ? action(t('common.newTask'), 'roadmap-add', { glyph: 'plus', style: 'primary' }) : '';
  const exportCalendar = hasSubjects
    ? action(t('common.exportCalendar'), 'export-calendar', {
        glyph: 'calendar-days', id: state.subjectId || undefined,
        title: t('common.exportCalendarTitle'),
      })
    : '';
  const header = pageHeading(t('roadmap.title'), t('roadmap.subtitle'), {
    art: '<span class="page-icon tone-sage">' + icon('route') + '</span>',
    controls: hasSubjects ? '<div class="page-heading-actions">' + exportCalendar + add + '</div>' : '',
  });
  if (!hasSubjects) return header + empty('book-open', t('subject.createFirstTitle'), t('subject.createFirstDesc'),
    action(t('common.newSubject'), 'new-subject', { glyph: 'plus', style: 'primary' }));

  return header + roadmapContent(data, state, {
    switcher: taskViewSwitcher('roadmap', 'standalone-roadmap'),
  });
}

export function roadmapDrawerMeta(task) {
  return statusBadge(task.status) + priorityBadge(task.priority) +
    '<span>' + icon('calendar-days') + html(dateRange(task)) + '</span>' +
    (task.estimatedMinutes ? '<span>' + icon('clock') + html(durationLabel(task.estimatedMinutes)) + '</span>' : '') +
    recurrenceBadge(task) + stopRecurrenceButton(task, true);
}

export function roadmapDrawer(task, subject) {
  return '<div class="roadmap-drawer-content"><header class="roadmap-drawer-header">' + subjectBadge(subject) +
    '<div class="roadmap-drawer-tools">' +
    '<button type="button" class="button compact-btn" data-action="start-focus" data-id="' + html(task.id) + '">' +
    icon('play') + '<span>' + html(t('focus.start')) + '</span></button>' +
    iconAction(t('tasks.editTask'), 'edit-task', 'pencil', task.id) +
    '<button type="button" class="icon-button" data-action="close-roadmap-task" aria-label="' + html(t('roadmap.drawerClose')) + '" autofocus>' +
    icon('x') + '</button></div></header><h2 id="roadmap-drawer-title">' + html(task.title) + '</h2>' +
    '<div id="roadmap-drawer-meta" class="roadmap-meta roadmap-drawer-meta">' + roadmapDrawerMeta(task) + '</div>' +
    '<div id="roadmap-subtasks" class="roadmap-drawer-subtasks"></div>' +
    '<form id="roadmap-notes" class="roadmap-notes field"><label for="roadmap-task-notes">' + html(t('roadmap.drawerNotes')) + '</label>' +
    '<textarea id="roadmap-task-notes" name="notes" maxlength="100000" rows="7" placeholder="' + html(t('roadmap.drawerNotesPlaceholder')) + '">' +
    html(task.notes) + '</textarea><div class="roadmap-form-actions"><p role="status" class="roadmap-notes-feedback"></p>' +
    '<button type="submit" class="button primary">' + html(t('roadmap.drawerSaveNotes')) + '</button></div></form><div id="roadmap-materials"></div></div>';
}
