import { getLocale, t, weekdayShort } from './i18n.js';
import {
  computeTodayGroups, computeWorkloadRadar, dayOfWeek, isRecurring, subtaskStats, taskDailyMinutes,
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
      html(task.id) + '" aria-expanded="' + expanded + '" title="' + html(t('subtasks.addSubtasks')) + '">' +
      icon('list-checks') + '<span>' + html(t('subtasks.heading')) + '</span></button>';
  }
  return '<button type="button" class="subtask-pill' + (stats.allDone ? ' subtask-pill-done' : '') +
    '" data-action="toggle-subtasks" data-id="' + html(task.id) + '" aria-expanded="' + expanded +
    '" title="' + html(t('subtasks.toggle', { done: stats.done, total: stats.total })) + '">' +
    icon(expanded ? 'chevron-down' : 'chevron-right') +
    '<span class="subtask-fraction">' + stats.done + '/' + stats.total + '</span>' +
    '<span class="subtask-mini-bar" aria-hidden="true"><span style="width:' + stats.percent + '%"></span></span></button>';
}

export function subtaskManager(task, uiState = {}, { heading = false } = {}) {
  const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
  const stats = subtaskStats(task);
  const editingId = uiState.editingSubtaskId || '';
  const header = heading
    ? '<div class="subtask-header"><div class="subtask-header-title"><h2>' + html(t('subtasks.heading')) + '</h2>' +
      (stats.total ? '<span class="subtask-summary-pill"><span class="subtask-fraction">' + stats.done + '/' + stats.total +
        '</span><span class="subtask-mini-bar" aria-hidden="true"><span style="width:' + stats.percent + '%"></span></span></span>' : '') +
      '</div></div>'
    : '';
  const prompt = stats.allDone && task.status !== 'Done'
    ? '<div class="subtask-complete-prompt" role="status">' + icon('circle-check') +
      '<span>' + html(t('tasks.markDone', { title: task.title })) + '?</span>' +
      '<button type="button" class="button primary compact-btn" data-action="complete-task" data-id="' + html(task.id) + '">' +
      icon('check') + '<span>' + html(t('common.done')) + '</span></button></div>'
    : '';
  const items = subtasks.length
    ? '<ul class="subtask-list" aria-label="' + html(t('subtasks.heading')) + '">' + subtasks.map((subtask, index) => {
      const compositeId = task.id + ':' + subtask.id;
      if (editingId === subtask.id) {
        return '<li class="subtask-item subtask-editing"><form class="subtask-edit-form" data-task-id="' + html(task.id) +
          '" data-subtask-id="' + html(subtask.id) + '"><input name="title" value="' + html(subtask.title) +
          '" maxlength="160" required aria-label="' + html(t('subtasks.editTitle')) + '"><button type="submit" class="button primary compact-btn">' + html(t('common.save')) + '</button>' +
          '<button type="button" class="button compact-btn" data-action="cancel-edit-subtask">' + html(t('common.cancel')) + '</button></form></li>';
      }
      return '<li class="subtask-item"><label class="subtask-label">' +
        '<input class="task-check subtask-check" type="checkbox" data-toggle-subtask="' + html(subtask.id) +
        '" data-task-id="' + html(task.id) + '"' + (subtask.done ? ' checked' : '') +
        ' aria-label="' + html(subtask.done ? t('tasks.markNotStarted', { title: subtask.title }) : t('tasks.markDone', { title: subtask.title })) + '">' +
        '<span class="' + (subtask.done ? 'completed-title' : '') + '">' + html(subtask.title) + '</span></label>' +
        '<div class="subtask-actions">' +
        (index > 0 ? iconAction(t('subtasks.moveUp'), 'move-subtask-up', 'chevron-up', compositeId) : '') +
        (index < subtasks.length - 1 ? iconAction(t('subtasks.moveDown'), 'move-subtask-down', 'chevron-down', compositeId) : '') +
        iconAction(t('subtasks.editTitle'), 'edit-subtask', 'pencil', subtask.id) +
        iconAction(t('subtasks.delete'), 'delete-subtask', 'trash-2', compositeId) +
        '</div></li>';
    }).join('') + '</ul>'
    : '';
  const addForm = '<form class="subtask-add-form" data-task-id="' + html(task.id) + '">' +
    '<input name="title" maxlength="160" required placeholder="' + html(t('subtasks.addPlaceholder')) + '" aria-label="' + html(t('subtasks.addAria')) + '">' +
    '<button type="submit" class="button compact-btn">' + icon('plus') + '<span>' + html(t('subtasks.addBtn')) + '</span></button></form>';
  return '<div class="subtask-panel">' + header + prompt + items + addForm + '</div>';
}

export function stopRecurrenceButton(task, compact = false) {
  if (!isRecurring(task)) return '';
  return '<button type="button" class="button ' + (compact ? 'compact-btn' : '') + ' stop-repeat-btn" data-action="stop-recurrence" data-id="' +
    html(task.id) + '" title="' + html(t('recurrence.stopRepeatingTitle')) + '">' + icon('repeat') + '<span>' + html(t('recurrence.stopRepeating')) + '</span></button>';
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
      '<label for="inline-capacity-input" class="sr-only">' + html(t('settings.capacityTitle')) + '</label>' +
      '<input id="inline-capacity-input" name="dailyCapacityMinutes" type="number" min="1" max="1440" step="15" value="' +
      html(capacity) + '" required>' +
      '<span class="capacity-unit">' + html(t('settings.capacityUnit')) + '</span>' +
      '<button type="submit" class="button primary compact-btn">' + html(t('common.save')) + '</button>' +
      '<button type="button" class="button compact-btn" data-action="cancel-edit-capacity">' + html(t('common.cancel')) + '</button></form>'
    : '<div class="capacity-display">' +
      '<span>' + html(t('radar.capacityLabel', { duration: durationLabel(capacity) })) + '</span>' +
      '<button type="button" class="button compact-btn" data-action="edit-capacity" title="' + html(t('radar.editCapacity')) + '">' +
      icon('pencil') + '<span>' + html(t('radar.editCapacity')) + '</span></button></div>';

  const bars = days.map(entry => {
    const dow = weekdayShort(dayOfWeek(entry.date));
    const dayNum = Number(entry.date.slice(8, 10));
    const stateLabel = { normal: t('radar.balanced'), 'near-limit': t('radar.busy'), overloaded: t('radar.overloaded') }[entry.state];
    const countText = entry.taskCount === 1 ? t('radar.tasksCountOne') : t('radar.tasksCountMany', { count: entry.taskCount });
    const tip = (entry.isToday ? t('common.today') + ' (' + formatDay(entry.date) + ')' : dow + ', ' + formatDay(entry.date)) +
      ' · ' + durationLabel(entry.minutes) + ' / ' + durationLabel(capacity) + ' (' + entry.percent + '%) · ' +
      countText + ' · ' + stateLabel;
    return '<button type="button" class="radar-day load-' + entry.state + (entry.isToday ? ' radar-today' : '') +
      '" data-action="radar-select-day" data-id="' + entry.date + '" aria-pressed="' + (selectedDay === entry.date) +
      '" title="' + html(tip) + '" aria-label="' + html(tip) + '">' +
      '<span class="radar-day-head"><strong>' + html(entry.isToday ? t('common.today') : dow) + '</strong><small>' + dayNum + '</small></span>' +
      '<span class="radar-bar-track" aria-hidden="true"><span class="radar-bar-fill" style="height:' + entry.barPercent + '%"></span></span>' +
      '<span class="radar-day-load">' + html(entry.minutes ? durationLabel(entry.minutes) : durationLabel(0)) + '</span>' +
      '<span class="radar-day-pct">' + entry.percent + '%</span></button>';
  }).join('');

  const filterBanner = selectedEntry
    ? '<div class="radar-filter-banner" role="status"><span>' + icon('calendar-days') +
      '<strong>' + (selectedEntry.isToday ? html(t('common.today')) + ', ' : '') + html(formatDay(selectedEntry.date)) +
      '</strong> · ' + html(durationLabel(selectedEntry.minutes)) + ' / ' + html(durationLabel(capacity)) +
      ' (' + html(selectedEntry.taskCount === 1 ? t('radar.tasksCountOne') : t('radar.tasksCountMany', { count: selectedEntry.taskCount })) + ')</span>' +
      '<button type="button" class="button compact-btn" data-action="radar-clear-day">' + icon('x') +
      '<span>' + html(t('radar.clearDayFilter')) + '</span></button></div>'
    : '';

  return '<section class="workload-radar' + (compact ? ' workload-radar-compact' : '') + '" aria-label="' + html(t('radar.title')) + '">' +
    '<div class="radar-header"><div class="radar-title-group"><span class="radar-icon">' + icon('gauge') + '</span><div>' +
    '<h2>' + html(t('radar.title')) + '</h2><p>' + html(t('common.today')) + ': <strong>' + html(durationLabel(todayEntry.minutes)) + '</strong> / ' +
    html(durationLabel(capacity)) + ' · 7d: ' + html(durationLabel(weekTotal)) + '</p></div></div>' +
    '<div class="radar-controls">' +
    '<div class="radar-legend" aria-hidden="true"><span class="legend-dot load-normal">' + html(t('radar.balanced')) + '</span>' +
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
      (overdue ? html(t('tasks.overdue')) + ' · ' + html(formatDay(task.deadline)) : html(dueLabel(task.deadline))) + '</span>'
    : (task.startDate ? '<span>' + icon('calendar-days') + html(dueLabel(task.startDate)) + '</span>' : '');

  const pinButton = slotIndex !== null
    ? iconAction(t('today.unpin'), 'today-unpin', 'pin-off', task.id)
    : '<button type="button" class="icon-button' + (isPinned ? ' is-pinned' : '') + '" data-action="' +
      (isPinned ? 'today-unpin' : 'today-pin') + '" data-id="' + html(task.id) + '"' +
      (!canPin ? ' disabled' : '') + ' aria-label="' + html(isPinned ? t('today.unpin') : t('today.pinToTop3')) +
      '" title="' + html(isPinned ? t('today.unpin') : t('today.pinToTop3')) + '">' +
      icon(isPinned ? 'pin-off' : 'pin') + '</button>';

  const focusButton = '<button type="button" class="button primary compact-btn today-focus-btn" data-action="start-focus" data-id="' +
    html(task.id) + '" title="' + html(t('tasks.startFocus')) + '">' +
    icon('play') + '<span>' + html(t('focus.start')) + '</span></button>';

  return '<article class="today-card' + (highlightOverdue || overdue ? ' today-card-overdue' : '') +
    (slotIndex !== null ? ' today-priority-card' : '') + '">' +
    '<div class="today-card-main">' +
    (slotIndex !== null ? '<span class="priority-rank" aria-label="#' + (slotIndex + 1) + '">' + (slotIndex + 1) + '</span>' : '') +
    '<input class="task-check" type="checkbox" data-toggle-task="' + html(task.id) + '"' +
    (task.status === 'Done' ? ' checked' : '') + ' aria-label="' + html(task.status === 'Done' ? t('tasks.markNotStarted', { title: task.title }) : t('tasks.markDone', { title: task.title })) + '">' +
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
    iconAction(t('tasks.taskDrawer'), 'open-roadmap-task', 'notebook-pen', task.id) +
    iconAction(t('tasks.editTask'), 'edit-task', 'pencil', task.id) +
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
        ? '<div class="priority-slot-picker"><select class="today-pin-select" data-today-pin aria-label="' + html(t('today.pinTaskAria')) + ' #' + (i + 1) + '">' +
          option('', t('today.pinTaskPlaceholder'), '') +
          available.map(item => {
            const sub = subjects.get(item.subjectId);
            return option(item.id, (sub ? sub.name + ' · ' : '') + item.title);
          }).join('') + '</select></div>'
        : '<span class="study-muted">' + html(t('today.topThreeEmpty')) + '</span>';
      cards.push('<div class="today-slot-empty"><span class="priority-rank priority-rank-empty">' + (i + 1) + '</span>' +
        '<div class="priority-slot-copy"><strong>#' + (i + 1) + '</strong>' + picker + '</div></div>');
    }
  }
  const doneCount = topThree.filter(task => task.status === 'Done').length;
  return '<section class="today-section today-top-three" aria-labelledby="today-top3-heading">' +
    '<div class="section-heading"><div class="today-section-title"><span class="today-section-icon tone-sage">' + icon('pin') + '</span>' +
    '<div><h2 id="today-top3-heading">' + html(t('today.topThreeTitle')) + '</h2>' +
    '<p class="study-muted">' + html(t('today.topThreeSubtitle')) + ' (' + doneCount + '/' + topThree.length + ')</p></div></div></div>' +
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
  const formattedDate = new Intl.DateTimeFormat(getLocale(), { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  const todayBlocks = data.dailyPlans?.[today]?.timeBlocks ?? [];
  const scheduledMins = todayBlocks.reduce((sum, block) => sum + block.durationMinutes, 0);
  const controls = data.subjects.length
    ? '<div class="page-heading-actions">' +
      action(t('common.exportCalendar'), 'export-calendar', {
        glyph: 'calendar-days', title: t('common.exportCalendarTitle'),
      }) + action(t('common.newTask'), 'new-task', { glyph: 'plus', style: 'primary' }) + '</div>'
    : '';
  const heading = '<div class="page-heading"><div class="page-heading-copy"><span class="page-icon tone-sage">' +
    icon('calendar-check') + '</span><div><h1>' + html(t('nav.today')) + '</h1><p>' + html(t('today.subtitle', { date: formattedDate })) + '</p></div></div>' + controls + '</div>';

  if (!data.subjects.length) {
    return heading + empty('book-open', t('subject.createFirstTitle'), t('subject.createFirstTodayDesc'),
      action(t('common.newSubject'), 'new-subject', { glyph: 'plus', style: 'primary' }));
  }

  const tabs = '<nav class="tabs today-tabs" aria-label="' + html(t('today.tabsAria')) + '">' +
    '<a href="#/today"' + (tab === 'overview' ? ' aria-current="page"' : '') + '>' +
      icon('calendar-check') + '<span>' + html(t('today.tabOverview')) + '</span></a>' +
    '<a href="#/today/schedule"' + (tab === 'schedule' ? ' aria-current="page"' : '') + '>' +
      icon('calendar-clock') + '<span>' + html(t('today.tabSchedule')) + '</span>' +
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
      '<div class="section-heading"><h2 id="today-radar-filter-heading">' + html(t('today.workloadFor', { day: formatDay(selectedDay) })) +
      ' <span class="today-group-count">' + dayTasks.length + '</span></h2>' +
      action(t('today.backToToday'), 'radar-clear-day', { glyph: 'arrow-right' }) + '</div>' +
      (dayTasks.length
        ? '<div class="today-list">' + dayTasks.map(task => todayTaskCard(task, subjects, groups.pinnedIds, uiState, { radarDay: selectedDay })).join('') + '</div>'
        : empty('calendar-days', t('today.noTasksOnDay', { day: formatDay(selectedDay) }), t('today.noTasksOnDayDesc'))) +
      '</section>';
  }

  const scheduleBanner = '<div class="today-schedule-callout study-panel">' +
    '<div class="today-schedule-callout-copy">' +
      '<span class="today-section-icon tone-sky">' + icon('calendar-clock') + '</span>' +
      '<div><strong>' + html(t('today.timeBlockingTitle')) + '</strong>' +
      '<p class="study-muted">' + html(todayBlocks.length
        ? (todayBlocks.length === 1
          ? t('today.timeBlockingSummaryOne', { duration: durationLabel(scheduledMins) })
          : t('today.timeBlockingSummaryMany', { count: todayBlocks.length, duration: durationLabel(scheduledMins) }))
        : t('today.timeBlockingEmpty')) + '</p></div>' +
    '</div>' +
    '<a class="button" href="#/today/schedule">' + icon('calendar-clock') + '<span>' + html(t('today.openHourlySchedule')) + '</span></a>' +
  '</div>';

  return heading +
    tabs +
    scheduleBanner +
    radar +
    topThreeSection(data, groups, subjects, uiState) +
    taskGroupSection('today-overdue-heading', t('today.overdueTitle'), t('today.overdueDesc'), 'circle-alert', 'rose',
      groups.overdue, subjects, groups.pinnedIds, uiState, { overdue: true, emptyText: t('today.overdueEmpty') }) +
    taskGroupSection('today-duesoon-heading', t('today.dueSoonTitle'), t('today.dueSoonDesc'), 'clock', 'peach',
      groups.dueSoon, subjects, groups.pinnedIds, uiState, { emptyText: t('today.dueSoonEmpty') }) +
    taskGroupSection('today-scheduled-heading', t('today.scheduledTitle'), t('today.scheduledDesc'), 'list-todo', 'sky',
      groups.scheduledToday, subjects, groups.pinnedIds, uiState, { emptyText: t('today.scheduledEmpty') });
}
