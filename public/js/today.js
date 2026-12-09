import {
  computeTodayGroups, computeWorkloadRadar, dayOfWeek, isRecurring, shortWeekdays, subtaskStats, taskDailyMinutes,
} from './planner.js';
import { scheduleView } from './schedule.js';
import { durationLabel } from './study.js';
import {
  action, colors, dateKey, dueLabel, empty, formatDay, html, icon, iconAction, option,
  priorityBadge, recurrenceBadge, statusBadge, subjectMark, subjectUrl,
} from './ui.js';

export function subtaskProgressPill(task, expanded = false, { allowEmpty = true } = {}) {
  const stats = subtaskStats(task);
  if (!stats.total && !allowEmpty) return '';
  if (!stats.total) {
    return '<button type="button" class="subtask-pill subtask-pill-empty" data-action="toggle-subtasks" data-id="' +
      html(task.id) + '" aria-expanded="' + expanded + '" title="Add or view subtasks">' +
      icon('list-checks') + '<span>Subtasks</span></button>';
  }
  return '<button type="button" class="subtask-pill' + (stats.allDone ? ' subtask-pill-done' : '') +
    '" data-action="toggle-subtasks" data-id="' + html(task.id) + '" aria-expanded="' + expanded +
    '" title="' + stats.done + ' of ' + stats.total + ' subtasks done">' +
    icon(expanded ? 'chevron-down' : 'chevron-right') +
    '<span class="subtask-fraction">' + stats.done + '/' + stats.total + '</span>' +
    '<span class="subtask-mini-bar" aria-hidden="true"><span style="width:' + stats.percent + '%"></span></span></button>';
}

export function subtaskManager(task, uiState = {}, { heading = false } = {}) {
  const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
  const stats = subtaskStats(task);
  const editingId = uiState.editingSubtaskId || '';
  const header = heading
    ? '<div class="subtask-header"><div class="subtask-header-title"><h2>Subtasks</h2>' +
      (stats.total ? '<span class="subtask-summary-pill"><span class="subtask-fraction">' + stats.done + '/' + stats.total +
        '</span><span class="subtask-mini-bar" aria-hidden="true"><span style="width:' + stats.percent + '%"></span></span></span>' : '') +
      '</div></div>'
    : '';
  const prompt = stats.allDone && task.status !== 'Done'
    ? '<div class="subtask-complete-prompt" role="status">' + icon('circle-check') +
      '<span>All subtasks checked off! Mark this task as Done?</span>' +
      '<button type="button" class="button primary compact-btn" data-action="complete-task" data-id="' + html(task.id) + '">' +
      icon('check') + '<span>Mark Done</span></button></div>'
    : '';
  const items = subtasks.length
    ? '<ul class="subtask-list" aria-label="Subtasks for ' + html(task.title) + '">' + subtasks.map((subtask, index) => {
      const compositeId = task.id + ':' + subtask.id;
      if (editingId === subtask.id) {
        return '<li class="subtask-item subtask-editing"><form class="subtask-edit-form" data-task-id="' + html(task.id) +
          '" data-subtask-id="' + html(subtask.id) + '"><input name="title" value="' + html(subtask.title) +
          '" maxlength="160" required aria-label="Edit subtask title"><button type="submit" class="button primary compact-btn">Save</button>' +
          '<button type="button" class="button compact-btn" data-action="cancel-edit-subtask">Cancel</button></form></li>';
      }
      return '<li class="subtask-item"><label class="subtask-label">' +
        '<input class="task-check subtask-check" type="checkbox" data-toggle-subtask="' + html(subtask.id) +
        '" data-task-id="' + html(task.id) + '"' + (subtask.done ? ' checked' : '') +
        ' aria-label="Mark subtask ' + html(subtask.title) + (subtask.done ? ' incomplete' : ' complete') + '">' +
        '<span class="' + (subtask.done ? 'completed-title' : '') + '">' + html(subtask.title) + '</span></label>' +
        '<div class="subtask-actions">' +
        (index > 0 ? iconAction('Move subtask up', 'move-subtask-up', 'chevron-up', compositeId) : '') +
        (index < subtasks.length - 1 ? iconAction('Move subtask down', 'move-subtask-down', 'chevron-down', compositeId) : '') +
        iconAction('Edit subtask', 'edit-subtask', 'pencil', subtask.id) +
        iconAction('Delete subtask', 'delete-subtask', 'trash-2', compositeId) +
        '</div></li>';
    }).join('') + '</ul>'
    : '<p class="subtask-empty">Break this task into smaller milestones.</p>';
  const addForm = '<form class="subtask-add-form" data-task-id="' + html(task.id) + '">' +
    '<input name="title" maxlength="160" required placeholder="Add a subtask…" aria-label="Add subtask to ' + html(task.title) + '">' +
    '<button type="submit" class="button compact-btn">' + icon('plus') + '<span>Add</span></button></form>';
  return '<div class="subtask-panel">' + header + prompt + items + addForm + '</div>';
}

export function stopRecurrenceButton(task, compact = false) {
  if (!isRecurring(task)) return '';
  return '<button type="button" class="button ' + (compact ? 'compact-btn' : '') + ' stop-repeat-btn" data-action="stop-recurrence" data-id="' +
    html(task.id) + '" title="Stop repeating this task">' + icon('repeat') + '<span>Stop Repeating</span></button>';
}

export function workloadRadar(data, { selectedDay = '', editingCapacity = false, subjectId = '', compact = false } = {}) {
  const today = dateKey();
  const capacity = data.settings?.dailyCapacityMinutes ?? 240;
  const days = computeWorkloadRadar(data.tasks, today, capacity, 7, subjectId);
  const todayEntry = days[0];
  const weekTotal = days.reduce((sum, entry) => sum + entry.minutes, 0);
  const selectedEntry = selectedDay && days.find(entry => entry.date === selectedDay);

  const capacityControl = editingCapacity
    ? '<form class="capacity-inline-form" data-capacity-form>' +
      '<label for="inline-capacity-input" class="sr-only">Daily capacity in minutes</label>' +
      '<input id="inline-capacity-input" name="dailyCapacityMinutes" type="number" min="1" max="1440" step="15" value="' +
      html(capacity) + '" required>' +
      '<span class="capacity-unit">min/day</span>' +
      '<button type="submit" class="button primary compact-btn">Save</button>' +
      '<button type="button" class="button compact-btn" data-action="cancel-edit-capacity">Cancel</button></form>'
    : '<div class="capacity-display">' +
      '<span>Daily limit: <strong>' + html(durationLabel(capacity)) + '</strong> <small>(' + capacity + 'm)</small></span>' +
      '<button type="button" class="button compact-btn" data-action="edit-capacity" title="Edit daily workload capacity">' +
      icon('pencil') + '<span>Edit capacity</span></button></div>';

  const bars = days.map(entry => {
    const dow = shortWeekdays[dayOfWeek(entry.date)];
    const dayNum = Number(entry.date.slice(8, 10));
    const stateLabel = { normal: 'Normal load', 'near-limit': 'Near capacity (>=80%)', overloaded: 'Overloaded (>100%)' }[entry.state];
    const tip = (entry.isToday ? 'Today (' + formatDay(entry.date) + ')' : dow + ', ' + formatDay(entry.date)) +
      ' · ' + durationLabel(entry.minutes) + ' / ' + durationLabel(capacity) + ' (' + entry.percent + '%) · ' +
      entry.taskCount + (entry.taskCount === 1 ? ' task' : ' tasks') + ' · ' + stateLabel;
    return '<button type="button" class="radar-day load-' + entry.state + (entry.isToday ? ' radar-today' : '') +
      '" data-action="radar-select-day" data-id="' + entry.date + '" aria-pressed="' + (selectedDay === entry.date) +
      '" title="' + html(tip) + '" aria-label="' + html(tip) + '">' +
      '<span class="radar-day-head"><strong>' + (entry.isToday ? 'Today' : dow) + '</strong><small>' + dayNum + '</small></span>' +
      '<span class="radar-bar-track" aria-hidden="true"><span class="radar-bar-fill" style="height:' + entry.barPercent + '%"></span></span>' +
      '<span class="radar-day-load">' + (entry.minutes ? durationLabel(entry.minutes) : '0m') + '</span>' +
      '<span class="radar-day-pct">' + entry.percent + '%</span></button>';
  }).join('');

  const filterBanner = selectedEntry
    ? '<div class="radar-filter-banner" role="status"><span>' + icon('calendar-days') +
      'Filtering tasks for <strong>' + (selectedEntry.isToday ? 'Today, ' : '') + html(formatDay(selectedEntry.date)) +
      '</strong> · ' + durationLabel(selectedEntry.minutes) + ' / ' + durationLabel(capacity) +
      ' (' + selectedEntry.taskCount + (selectedEntry.taskCount === 1 ? ' task' : ' tasks') + ')</span>' +
      '<button type="button" class="button compact-btn" data-action="radar-clear-day">' + icon('x') +
      '<span>Clear filter</span></button></div>'
    : '';

  return '<section class="workload-radar' + (compact ? ' workload-radar-compact' : '') + '" aria-label="7-day workload capacity radar">' +
    '<div class="radar-header"><div class="radar-title-group"><span class="radar-icon">' + icon('gauge') + '</span><div>' +
    '<h2>7-Day Workload Radar</h2><p>Today: <strong>' + durationLabel(todayEntry.minutes) + '</strong> of ' +
    durationLabel(capacity) + ' · 7-day scheduled: ' + durationLabel(weekTotal) + '</p></div></div>' +
    '<div class="radar-controls">' +
    '<div class="radar-legend" aria-hidden="true"><span class="legend-dot load-normal">Normal</span>' +
    '<span class="legend-dot load-near-limit">&ge;80%</span><span class="legend-dot load-overloaded">&gt;100%</span></div>' +
    capacityControl + '</div></div>' +
    '<div class="radar-grid">' + bars + '</div>' +
    filterBanner + '</section>';
}

function subjectChip(subject) {
  if (!subject) return '';
  const color = Object.hasOwn(colors, subject.color) ? subject.color : 'gray';
  return '<a href="' + subjectUrl(subject.id) + '" class="badge roadmap-subject tone-' + color + '">' +
    subjectMark(subject, 'tiny-mark') + '<span>' + html(subject.name) + '</span></a>';
}

function todayTaskCard(task, subjects, pinnedIds, uiState, { slotIndex = null, highlightOverdue = false, radarDay = '' } = {}) {
  const subject = subjects.get(task.subjectId);
  const today = dateKey();
  const isPinned = pinnedIds.includes(task.id);
  const canPin = isPinned || pinnedIds.length < 3;
  const expanded = uiState.expandedSubtasks?.has(task.id);
  const overdue = task.status !== 'Done' && task.deadline && task.deadline < today;
  const dailyShare = radarDay ? taskDailyMinutes(task, radarDay) : null;
  const durationMeta = radarDay
    ? (dailyShare ? '<span>' + icon('clock') + durationLabel(dailyShare) + ' on day' +
        (task.estimatedMinutes && task.estimatedMinutes !== dailyShare ? ' (' + durationLabel(task.estimatedMinutes) + ' total)' : '') + '</span>' : '')
    : (task.estimatedMinutes ? '<span>' + icon('clock') + durationLabel(task.estimatedMinutes) + '</span>' : '');
  const deadlineMeta = task.deadline
    ? '<span class="' + (overdue ? 'today-overdue-text' : '') + '">' + icon('calendar-days') +
      (overdue ? 'Overdue · ' + html(formatDay(task.deadline)) : 'Due ' + html(dueLabel(task.deadline))) + '</span>'
    : (task.startDate ? '<span>' + icon('calendar-days') + 'Starts ' + html(dueLabel(task.startDate)) + '</span>' : '');

  const pinButton = slotIndex !== null
    ? iconAction('Remove from Top 3 Priorities', 'today-unpin', 'pin-off', task.id)
    : '<button type="button" class="icon-button' + (isPinned ? ' is-pinned' : '') + '" data-action="' +
      (isPinned ? 'today-unpin' : 'today-pin') + '" data-id="' + html(task.id) + '"' +
      (!canPin ? ' disabled' : '') + ' aria-label="' +
      (isPinned ? 'Unpin from Top 3' : canPin ? 'Pin to Top 3 Priorities' : 'Top 3 Priorities full') +
      '" title="' + (isPinned ? 'Pinned in Top 3 (click to unpin)' : canPin ? 'Pin to Top 3 Priorities' : 'Top 3 Priorities full') + '">' +
      icon(isPinned ? 'pin-off' : 'pin') + '</button>';

  const focusButton = '<button type="button" class="button primary compact-btn today-focus-btn" data-action="start-focus" data-id="' +
    html(task.id) + '" title="Open Focus Studio with ' + html(task.title) + ' pre-selected">' +
    icon('play') + '<span>Start Focus</span></button>';

  return '<article class="today-card' + (highlightOverdue || overdue ? ' today-card-overdue' : '') +
    (slotIndex !== null ? ' today-priority-card' : '') + '">' +
    '<div class="today-card-main">' +
    (slotIndex !== null ? '<span class="priority-rank" aria-label="Priority ' + (slotIndex + 1) + '">' + (slotIndex + 1) + '</span>' : '') +
    '<input class="task-check" type="checkbox" data-toggle-task="' + html(task.id) + '"' +
    (task.status === 'Done' ? ' checked' : '') + ' aria-label="Mark ' + html(task.title) +
    (task.status === 'Done' ? ' incomplete' : ' complete') + '">' +
    '<div class="today-card-body"><div class="today-card-title-row">' +
    '<a class="today-task-link' + (task.status === 'Done' ? ' completed-title' : '') + '" href="#/tasks/' + html(task.id) + '">' +
    html(task.title) + '</a>' +
    recurrenceBadge(task, true) +
    (slotIndex === null && isPinned ? '<span class="badge pinned-badge">' + icon('pin') + 'Top 3</span>' : '') +
    '</div><div class="today-card-meta">' +
    subjectChip(subject) +
    statusBadge(task.status) +
    priorityBadge(task.priority) +
    deadlineMeta +
    durationMeta +
    subtaskProgressPill(task, expanded) +
    '</div></div>' +
    '<div class="today-card-actions">' +
    focusButton +
    pinButton +
    iconAction('Task details', 'open-roadmap-task', 'notebook-pen', task.id) +
    iconAction('Edit task', 'edit-task', 'pencil', task.id) +
    '</div></div>' +
    (expanded ? subtaskManager(task, uiState) : '') +
    '</article>';
}

function topThreeSection(data, groups, subjects, uiState) {
  const { topThree, pinnedIds } = groups;
  const available = data.tasks.filter(task => task.status !== 'Done' && !pinnedIds.includes(task.id));
  const cards = [];
  for (let i = 0; i < 3; i++) {
    const task = topThree[i];
    if (task) {
      cards.push(todayTaskCard(task, subjects, pinnedIds, uiState, { slotIndex: i }));
    } else {
      const picker = available.length
        ? '<div class="priority-slot-picker"><select class="today-pin-select" data-today-pin aria-label="Select priority #' + (i + 1) + '">' +
          option('', 'Pick a task for Priority #' + (i + 1) + '…', '') +
          available.map(item => {
            const sub = subjects.get(item.subjectId);
            return option(item.id, (sub ? sub.name + ' · ' : '') + item.title);
          }).join('') + '</select></div>'
        : '<span class="study-muted">No other active tasks available to pin.</span>';
      cards.push('<div class="today-slot-empty"><span class="priority-rank priority-rank-empty">' + (i + 1) + '</span>' +
        '<div class="priority-slot-copy"><strong>Priority slot #' + (i + 1) + '</strong>' + picker + '</div></div>');
    }
  }
  const doneCount = topThree.filter(task => task.status === 'Done').length;
  return '<section class="today-section today-top-three" aria-labelledby="today-top3-heading">' +
    '<div class="section-heading"><div class="today-section-title"><span class="today-section-icon tone-sage">' + icon('pin') + '</span>' +
    '<div><h2 id="today-top3-heading">Top 3 Priorities</h2>' +
    '<p class="study-muted">Pin up to 3 most important tasks across your subjects for today (' +
    (topThree.length ? doneCount + '/' + topThree.length + ' done' : '0/3 pinned') + ').</p></div></div></div>' +
    '<div class="today-list">' + cards.join('') + '</div></section>';
}

function taskGroupSection(id, title, subtitle, glyph, tone, tasks, subjects, pinnedIds, uiState, { overdue = false, emptyText } = {}) {
  return '<section class="today-section' + (overdue && tasks.length ? ' today-section-overdue' : '') + '" aria-labelledby="' + id + '">' +
    '<div class="section-heading"><div class="today-section-title"><span class="today-section-icon tone-' + tone + '">' + icon(glyph) + '</span>' +
    '<div><h2 id="' + id + '">' + html(title) + ' <span class="today-group-count">' + tasks.length + '</span></h2>' +
    '<p class="study-muted">' + html(subtitle) + '</p></div></div></div>' +
    (tasks.length
      ? '<div class="today-list">' + tasks.map(task => todayTaskCard(task, subjects, pinnedIds, uiState, { highlightOverdue: overdue })).join('') + '</div>'
      : '<div class="today-empty-row">' + icon('circle-check') + '<span>' + html(emptyText) + '</span></div>') +
    '</section>';
}

export function todayActionCount(data) {
  const today = dateKey();
  const { pinnedIds, overdue, dueSoon, scheduledToday } = computeTodayGroups(data, today);
  const unique = new Set([
    ...pinnedIds.filter(id => data.tasks.find(t => t.id === id)?.status !== 'Done'),
    ...overdue.map(t => t.id),
    ...dueSoon.map(t => t.id),
    ...scheduledToday.map(t => t.id),
  ]);
  return unique.size;
}

export function todayPage(data, uiState = {}) {
  const today = dateKey();
  const tab = uiState.todayTab === 'schedule' ? 'schedule' : 'overview';
  const formattedDate = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  const todayBlocks = data.dailyPlans?.[today]?.timeBlocks ?? [];
  const scheduledMins = todayBlocks.reduce((sum, block) => sum + block.durationMinutes, 0);
  const controls = data.subjects.length
    ? '<div class="page-heading-actions">' +
      action('Export Calendar (.ics)', 'export-calendar', {
        glyph: 'calendar-days', title: 'Download task deadlines and time blocks as an .ics file for Google or Apple Calendar',
      }) + action('New task', 'new-task', { glyph: 'plus', style: 'primary' }) + '</div>'
    : '';
  const heading = '<div class="page-heading"><div class="page-heading-copy"><span class="page-icon tone-sage">' +
    icon('calendar-check') + '</span><div><h1>Today</h1><p>' + html(formattedDate) +
    ' · Focus on what matters most right now.</p></div></div>' + controls + '</div>';

  if (!data.subjects.length) {
    return heading + empty('book-open', 'Create a subject first', 'Add a subject and tasks to build your daily execution plan.',
      action('New subject', 'new-subject', { glyph: 'plus', style: 'primary' }));
  }

  const tabs = '<nav class="tabs today-tabs" aria-label="Today views">' +
    '<a href="#/today"' + (tab === 'overview' ? ' aria-current="page"' : '') + '>' +
      icon('calendar-check') + '<span>Execution Overview</span></a>' +
    '<a href="#/today/schedule"' + (tab === 'schedule' ? ' aria-current="page"' : '') + '>' +
      icon('calendar-clock') + '<span>Hourly Schedule</span>' +
      (todayBlocks.length ? '<span class="today-group-count">' + todayBlocks.length + '</span>' : '') + '</a>' +
  '</nav>';

  if (tab === 'schedule') {
    return heading + tabs + scheduleView(data, uiState);
  }

  const subjects = new Map(data.subjects.map(item => [item.id, item]));
  const groups = computeTodayGroups(data, today);
  const selectedDay = uiState.todayRadarDay || '';
  const radar = workloadRadar(data, {
    selectedDay,
    editingCapacity: uiState.editingCapacity,
    compact: true,
  });

  if (selectedDay) {
    const radarDays = computeWorkloadRadar(data.tasks, today, data.settings?.dailyCapacityMinutes ?? 240, 7);
    const dayEntry = radarDays.find(item => item.date === selectedDay);
    const dayTasks = dayEntry ? dayEntry.items.map(item => item.task) : [];
    return heading + tabs + radar +
      '<section class="today-section" aria-labelledby="today-radar-filter-heading">' +
      '<div class="section-heading"><h2 id="today-radar-filter-heading">Workload for ' + html(formatDay(selectedDay)) +
      ' <span class="today-group-count">' + dayTasks.length + '</span></h2>' +
      action('Back to Today sections', 'radar-clear-day', { glyph: 'arrow-right' }) + '</div>' +
      (dayTasks.length
        ? '<div class="today-list">' + dayTasks.map(task => todayTaskCard(task, subjects, groups.pinnedIds, uiState, { radarDay: selectedDay })).join('') + '</div>'
        : empty('calendar-days', 'No tasks scheduled on ' + formatDay(selectedDay), 'Tasks with deadlines or active date ranges covering this day appear here.')) +
      '</section>';
  }

  const scheduleBanner = '<div class="today-schedule-callout study-panel">' +
    '<div class="today-schedule-callout-copy">' +
      '<span class="today-section-icon tone-sky">' + icon('calendar-clock') + '</span>' +
      '<div><strong>Daily Time Blocking</strong>' +
      '<p class="study-muted">' + (todayBlocks.length
        ? todayBlocks.length + (todayBlocks.length === 1 ? ' time block' : ' time blocks') + ' (' + html(durationLabel(scheduledMins)) + ') scheduled on today’s hourly grid.'
        : 'Drag tasks onto the 06:00–23:00 timeline to map out your day in 30-minute blocks.') + '</p></div>' +
    '</div>' +
    '<a class="button" href="#/today/schedule">' + icon('calendar-clock') + '<span>Open Hourly Schedule</span></a>' +
  '</div>';

  return heading +
    tabs +
    scheduleBanner +
    radar +
    topThreeSection(data, groups, subjects, uiState) +
    taskGroupSection('today-overdue-heading', 'Overdue', 'Active tasks whose deadline has passed.', 'circle-alert', 'rose',
      groups.overdue, subjects, groups.pinnedIds, uiState, { overdue: true, emptyText: 'All caught up — no overdue tasks!' }) +
    taskGroupSection('today-duesoon-heading', 'Due Soon (Next 48 Hours)', 'Active tasks due today or tomorrow.', 'clock', 'peach',
      groups.dueSoon, subjects, groups.pinnedIds, uiState, { emptyText: 'Nothing due in the next 48 hours.' }) +
    taskGroupSection('today-scheduled-heading', 'Scheduled Today', 'Tasks starting today or currently in progress.', 'list-todo', 'sky',
      groups.scheduledToday, subjects, groups.pinnedIds, uiState, { emptyText: 'No other tasks scheduled or in progress today.' });
}
