import {
  appearanceControlsMarkup, dashboardCardCover, subjectCoverBanner, subjectXpHeaderBar,
} from './appearance.js';
import { getLanguage, getLocale, priorityLabel, readingStatusLabel, statusLabel, t } from './i18n.js';
import {
  action, dateKey, dueLabel, empty, formatDay, html, icon, iconAction, option, priorities,
  priorityBadge, recurrenceBadge, sizeLabel, statusBadge, statuses, subjectMark, subjectUrl,
} from './ui.js';
import { computeSubjectXP } from './theme-xp-model.js';
import { readingStatuses } from './knowledge.js';
import { kanbanBoard, taskViewSwitcher } from './kanban.js';
import { milestonesWidget } from './milestones.js';
import { backlinksFooter } from './note-graph.js';
import { materialUrl, parentSubject, readingBadge, tagCounts, tagEditor, tagLinks } from './knowledge-ui.js';
import { isRecurring, recurrenceSummary } from './planner.js';
import { computeGoalProgress } from './retention.js';
import { roadmapContent } from './roadmap.js';
import { durationLabel } from './study.js';
import { stopRecurrenceButton, subtaskManager, subtaskProgressPill } from './today.js';

const upcomingDeadline = task => task.status !== 'Done' && task.deadline >= dateKey();
const soon = task => upcomingDeadline(task) && task.deadline <= dateKey(6);

export function taskCheckbox(task) {
  const label = task.status === 'Done'
    ? t('tasks.markNotStarted', { title: task.title })
    : t('tasks.markDone', { title: task.title });
  return '<input class="task-check" type="checkbox" data-toggle-task="' + html(task.id) + '"' +
    (task.status === 'Done' ? ' checked' : '') + ' aria-label="' + html(label) + '">';
}

function taskTitle(task, mobileSubject, { showSubtaskToggle = false, expanded = false } = {}) {
  const pill = showSubtaskToggle
    ? subtaskProgressPill(task, expanded)
    : subtaskProgressPill(task, false, { allowEmpty: false });
  return '<div class="task-name">' + taskCheckbox(task) + '<div class="task-name-body"><div class="task-title-line"><a class="' +
    (task.status === 'Done' ? 'completed-title' : '') + '" href="#/tasks/' + html(task.id) + '">' + html(task.title) + '</a>' +
    recurrenceBadge(task, true) + pill + '</div>' +
    (mobileSubject ? '<small class="dashboard-mobile-subject">' + html(mobileSubject.name) + '</small>' : '') + '</div></div>';
}

function subjectLabel(subject) {
  return subject ? '<a class="subject-label" href="' + subjectUrl(subject.id) + '">' +
    subjectMark(subject, 'tiny-mark') + '<span>' + html(subject.name) + '</span></a>' : '—';
}

function dashboardCard(subject, tasks, data) {
  const completed = tasks.filter(task => task.status === 'Done').length;
  const progress = tasks.length ? Math.round(completed / tasks.length * 100) : 0;
  const upcoming = tasks.filter(upcomingDeadline).length;
  const xp = computeSubjectXP(subject.id, data);
  const cover = dashboardCardCover(subject);
  return '<article class="subject-card tone-' + html(subject.color) + (cover ? ' has-cover' : '') + '"><a href="' + subjectUrl(subject.id) +
    '" class="card-link">' + cover + '<div class="card-body"><div class="card-top">' + subjectMark(subject) +
    '<div class="card-top-right"><span class="badge card-level-pill" title="' + html(xp.totalXP + ' XP · ' + t('subject.xpToNext', { current: xp.xpIntoLevel, next: xp.xpForNextLevel, nextLevel: xp.level + 1 })) +
    '">' + html(t('subject.levelBadge', { level: xp.level })) + '</span><span class="card-arrow">' + icon('arrow-up-right') + '</span></div></div><h3>' +
    html(subject.name) + '</h3><p class="card-description">' + html(subject.description || t('dashboard.noDescription')) +
    '</p><div class="card-progress"><span>' + html(t('dashboard.progress')) + '</span><strong>' + progress +
    '%</strong></div><progress max="100" value="' + progress + '" aria-label="' + html(t('dashboard.taskCompletion')) + '"></progress>' +
    '<div class="card-footer"><span>' + icon('circle-check') + html(t('dashboard.tasksDoneRatio', { done: completed, total: tasks.length })) + '</span><span>' +
    icon('calendar-days') + html(t('dashboard.upcomingCount', { count: upcoming })) + '</span></div></div></a></article>';
}

function metric(glyph, color, count, label) {
  return '<div class="metric"><span class="metric-icon tone-' + color + '">' + icon(glyph) + '</span>' +
    '<div><strong>' + count + '</strong><span>' + html(label) + '</span></div></div>';
}

function goalRingSvg(percent, clampedPercent, tone, compact = false) {
  const r = 44;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - clampedPercent / 100);
  return '<div class="goal-ring-visual tone-' + tone + (compact ? ' is-compact' : '') + '">' +
    '<svg viewBox="0 0 108 108" class="goal-ring-svg" role="img" aria-label="' + html(t('dashboard.goalSvgAria', { percent })) + '">' +
      '<circle class="goal-ring-track" cx="54" cy="54" r="' + r + '"></circle>' +
      '<circle class="goal-ring-progress" cx="54" cy="54" r="' + r + '" stroke-dasharray="' +
        circumference.toFixed(2) + '" stroke-dashoffset="' + offset.toFixed(2) + '"></circle>' +
    '</svg>' +
    '<span class="goal-ring-pct">' + percent + '%</span>' +
  '</div>';
}

export function studyGoalRings(data, { compact = false, editing = false } = {}) {
  const { daily, weekly } = computeGoalProgress(data);
  const statusCopy = goal => goal.reached
    ? '<span class="badge goal-reached-badge">' + icon('circle-check') + '<span>' + html(t('dashboard.goalReached')) + '</span></span>'
    : '<span class="study-muted">' + html(t('dashboard.remaining', { duration: durationLabel(goal.remaining) })) + '</span>';

  if (compact) {
    return '<section class="dashboard-goals" aria-label="' + html(t('dashboard.goalProgressAria')) + '">' +
      '<div class="study-panel dashboard-goal-card">' +
        goalRingSvg(daily.percent, daily.clampedPercent, 'sage', true) +
        '<div class="goal-ring-copy"><div class="goal-ring-title"><strong>' + html(t('dashboard.dailyGoal')) + '</strong>' + statusCopy(daily) + '</div>' +
        '<p class="goal-ring-numbers">' + html(durationLabel(daily.logged)) + ' <span>/ ' + html(durationLabel(daily.goal)) + '</span></p></div>' +
      '</div>' +
      '<div class="study-panel dashboard-goal-card">' +
        goalRingSvg(weekly.percent, weekly.clampedPercent, 'lavender', true) +
        '<div class="goal-ring-copy"><div class="goal-ring-title"><strong>' + html(t('dashboard.weeklyGoal')) + '</strong>' + statusCopy(weekly) + '</div>' +
        '<p class="goal-ring-numbers">' + html(durationLabel(weekly.logged)) + ' <span>/ ' + html(durationLabel(weekly.goal)) + '</span></p>' +
        '<a class="text-link goal-mini-link" href="#/analytics">' + html(t('dashboard.analyticsAndGoals')) + ' ' + icon('arrow-right') + '</a></div>' +
      '</div>' +
    '</section>';
  }

  const editForm = editing
    ? '<form class="goal-inline-form" data-goals-form>' +
        '<label class="field"><span>' + html(t('form.dailyGoalMinutes')) + '</span>' +
          '<input id="inline-goal-daily" name="dailyMinutes" type="number" min="1" max="1440" step="5" value="' + daily.goal + '" required></label>' +
        '<label class="field"><span>' + html(t('form.weeklyGoalMinutes')) + '</span>' +
          '<input id="inline-goal-weekly" name="weeklyMinutes" type="number" min="1" max="10080" step="15" value="' + weekly.goal + '" required></label>' +
        '<div class="goal-inline-actions">' +
          '<button type="submit" class="button primary">' + html(t('dashboard.saveGoals')) + '</button>' +
          '<button type="button" class="button" data-action="cancel-edit-goals">' + html(t('common.cancel')) + '</button>' +
        '</div>' +
      '</form>'
    : '';

  return '<section class="study-panel study-goals-panel" aria-labelledby="study-goals-heading">' +
    '<div class="study-panel-heading">' +
      '<div><h2 id="study-goals-heading">' + html(t('dashboard.studyGoals')) + '</h2><p class="study-muted">' + html(t('dashboard.goalWeekMeta', { week: weekly.weekLabel })) + '</p></div>' +
      (editing ? '' : action(t('dashboard.editGoals'), 'edit-study-goals', { glyph: 'pencil' })) +
    '</div>' +
    editForm +
    '<div class="study-goals-grid">' +
      '<div class="goal-ring-card' + (daily.reached ? ' is-reached' : '') + '">' +
        goalRingSvg(daily.percent, daily.clampedPercent, 'sage') +
        '<div class="goal-ring-copy">' +
          '<h3>' + html(t('dashboard.dailyGoal')) + '</h3>' +
          '<p class="goal-ring-numbers">' + html(durationLabel(daily.logged)) + ' <span>' + html(t('dashboard.ofShort', { target: durationLabel(daily.goal) })) + '</span></p>' +
          statusCopy(daily) +
        '</div>' +
      '</div>' +
      '<div class="goal-ring-card' + (weekly.reached ? ' is-reached' : '') + '">' +
        goalRingSvg(weekly.percent, weekly.clampedPercent, 'lavender') +
        '<div class="goal-ring-copy">' +
          '<h3>' + html(t('dashboard.weeklyGoal')) + '</h3>' +
          '<p class="goal-ring-numbers">' + html(durationLabel(weekly.logged)) + ' <span>' + html(t('dashboard.ofShort', { target: durationLabel(weekly.goal) })) + '</span></p>' +
          statusCopy(weekly) +
        '</div>' +
      '</div>' +
    '</div>' +
  '</section>';
}

export function dashboard(data) {
  const openTasks = data.tasks.filter(task => task.status !== 'Done');
  const upcoming = openTasks.filter(upcomingDeadline)
    .sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 4);
  const today = new Intl.DateTimeFormat(getLocale(), { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  const cards = data.subjects.map(subject => dashboardCard(subject,
    data.tasks.filter(task => task.subjectId === subject.id), data));
  const newSubjectBtn = '<button type="button" class="button primary new-subject-dropdown-btn" data-action="new-subject" aria-haspopup="menu" aria-expanded="false">' +
    icon('plus') + '<span>' + html(t('common.newSubject')) + '</span>' + icon('chevron-down') + '</button>';
  const subjectHeaderTools = '<div class="subject-section-tools">' +
    '<button type="button" class="button" data-action="open-templates">' + icon('layout-template') + '<span>' + html(t('dashboard.templatesBtn')) + '</span></button>' +
    newSubjectBtn +
  '</div>';

  return milestonesWidget(data) +
    '<section class="hero" aria-labelledby="dashboard-title"><div class="hero-art" aria-hidden="true"></div>' +
    '<div class="hero-content"><div class="hero-date">' + icon('calendar-days') + html(today) +
    '</div><h1 id="dashboard-title">' + html(t('dashboard.studyDashboard')) + '</h1><p>' + html(t('dashboard.heroSubtitle')) + '</p></div></section>' +
    '<section class="metrics" aria-label="' + html(t('dashboard.workspaceOverview')) + '">' +
    metric('book-open', 'sage', data.subjects.length, t('dashboard.subjectsCount')) +
    metric('list-todo', 'lavender', openTasks.length, t('dashboard.openTasks')) +
    metric('calendar-days', 'peach', data.tasks.filter(soon).length, t('dashboard.dueIn7Days')) +
    '</section>' +
    studyGoalRings(data, { compact: true }) +
    '<section class="dashboard-section" aria-labelledby="subject-heading"><div class="section-heading">' +
    '<h2 id="subject-heading">' + html(t('dashboard.mySubjects')) + '</h2>' + subjectHeaderTools +
    '</div>' + (cards.length ? '<div class="subject-grid">' + cards.join('') + '</div>' :
      empty('book-open', t('dashboard.noSubjectsTitle'), t('dashboard.noSubjectsDesc'),
        newSubjectBtn)) +
    '</section><section class="dashboard-section" aria-labelledby="upcoming-heading"><div class="section-heading">' +
    '<h2 id="upcoming-heading">' + html(t('dashboard.upcomingDeadlines')) + '</h2><a href="#/tasks" class="text-link">' + html(t('dashboard.viewAllTasks')) + ' ' +
    icon('arrow-right') + '</a></div>' +
    (upcoming.length ? '<div class="table-frame"><table class="task-table dashboard-table">' +
      '<thead><tr><th scope="col">' + html(t('tasks.colTask')) + '</th><th scope="col">' + html(t('tasks.colSubject')) + '</th><th scope="col">' + html(t('tasks.colPriority')) + '</th><th scope="col">' + html(t('tasks.colDeadline')) + '</th></tr></thead><tbody>' +
      upcoming.map(task => {
        const subject = data.subjects.find(item => item.id === task.subjectId);
        return '<tr><td>' + taskTitle(task, subject) + '</td><td>' + subjectLabel(subject) + '</td><td>' +
          priorityBadge(task.priority) + '</td><td class="date-cell">' + html(dueLabel(task.deadline)) + '</td></tr>';
      }).join('') +
      '</tbody></table></div>' : empty('calendar-days', t('dashboard.noUpcomingTitle'), t('dashboard.noUpcomingDesc'))) +
    '</section>';
}

export function pageHeading(title, description, { art = '', controls = '' } = {}) {
  return '<div class="page-heading"><div class="page-heading-copy">' + art + '<div><h1>' + html(title) +
    '</h1>' + (description ? '<p>' + html(description) + '</p>' : '') + '</div></div>' + controls + '</div>';
}

function taskFilters(filters, subjectId, { viewMode = 'list', scope = 'global', subjects = [] } = {}) {
  const isKanban = viewMode === 'kanban';
  const subjectFilter = isKanban && !subjectId
    ? '<div class="filter-select"><select id="kanban-subject" aria-label="' + html(t('common.subject')) + '">' +
        option('', t('tasks.allSubjects'), filters.kanbanSubjectId || '') +
        subjects.map(sub => option(sub.id, sub.name, filters.kanbanSubjectId || '')).join('') +
      '</select></div>'
    : '';
  const statusFilter = isKanban
    ? ''
    : '<div class="filter-select"><select id="task-status" aria-label="' + html(t('tasks.colStatus')) + '">' +
        option('', t('tasks.allStatuses'), filters.status) + statuses.map(status => option(status, statusLabel(status), filters.status)).join('') +
      '</select></div>';
  return '<div class="task-tools">' +
    taskViewSwitcher(viewMode, scope) +
    '<label class="filter-search">' + icon('search') +
    '<span class="sr-only">' + html(t('tasks.searchLabel')) + '</span><input type="search" id="task-search" placeholder="' + html(t('tasks.searchPlaceholder')) + '" value="' +
    html(filters.search) + '"></label>' +
    subjectFilter +
    statusFilter +
    '<div class="filter-select"><select id="task-priority" aria-label="' + html(t('tasks.colPriority')) + '">' +
    option('', t('tasks.allPriorities'), filters.priority) + priorities.map(priority => option(priority, priorityLabel(priority), filters.priority)).join('') +
    '</select></div><div class="task-tools-action">' + action(t('common.newTask'), 'new-task', { glyph: 'plus', style: 'primary', id: subjectId }) +
    '</div></div>';
}

export function taskList(data, filters, subjectId, uiState = {}) {
  const rawTasks = data.tasks.filter(task => !subjectId || task.subjectId === subjectId);
  const search = filters.search.trim().toLowerCase();
  const tasks = rawTasks.filter(task => (!filters.status || task.status === filters.status) &&
    (!filters.priority || task.priority === filters.priority) &&
    (!search || (task.title + '\n' + task.notes).toLowerCase().includes(search)));
  if (!rawTasks.length) return empty('list-todo', t('tasks.noTasksTitle'), t('tasks.noTasksDesc'));
  if (!tasks.length) return empty('search', t('tasks.noMatchTitle'), t('tasks.noMatchDesc'),
    action(t('tasks.clearFilters'), 'clear-filters'));
  const colCount = subjectId ? 5 : 6;
  return '<div class="table-frame"><table class="task-table"><thead><tr><th scope="col">' + html(t('tasks.colTask')) + '</th>' +
    (subjectId ? '' : '<th scope="col">' + html(t('tasks.colSubject')) + '</th>') +
    '<th scope="col">' + html(t('tasks.colStatus')) + '</th><th scope="col">' + html(t('tasks.colPriority')) + '</th><th scope="col">' + html(t('tasks.colDeadline')) + '</th><th scope="col"><span class="sr-only">' + html(t('tasks.colActions')) + '</span></th>' +
    '</tr></thead><tbody>' + tasks.map(task => {
      const overdue = task.status !== 'Done' && task.deadline && task.deadline < dateKey();
      const expanded = Boolean(uiState.expandedSubtasks?.has(task.id));
      return '<tr' + (expanded ? ' class="task-row-expanded"' : '') + '><td>' +
        taskTitle(task, undefined, { showSubtaskToggle: true, expanded }) + '</td>' +
        (subjectId ? '' : '<td>' + subjectLabel(data.subjects.find(subject => subject.id === task.subjectId)) + '</td>') +
        '<td>' + statusBadge(task.status) + '</td><td>' + priorityBadge(task.priority) + '</td><td class="date-cell' +
        (overdue ? ' overdue' : '') + '">' + html(dueLabel(task.deadline)) + (overdue ? '<span class="sr-only"> ' + html(t('tasks.overdue')) + '</span>' : '') +
        '</td><td class="row-actions">' +
        iconAction(t('tasks.startFocus'), 'start-focus', 'play', task.id) +
        iconAction(t('tasks.taskDrawer'), 'open-roadmap-task', 'notebook-pen', task.id) +
        iconAction(t('tasks.editTask'), 'edit-task', 'pencil', task.id) +
        iconAction(t('tasks.deleteTask'), 'delete-task', 'trash-2', task.id) + '</td></tr>' +
        (expanded ? '<tr class="task-subtask-row"><td colspan="' + colCount + '">' + subtaskManager(task, uiState) + '</td></tr>' : '');
    }).join('') + '</tbody></table></div>';
}

export function allTasks(data, filters, uiState = {}, roadmapState = {}) {
  const viewMode = uiState.globalTaskView || 'list';
  let body;
  if (!data.subjects.length) {
    body = empty('book-open', t('subject.createFirstTitle'), t('subject.createFirstDesc'),
      action(t('common.newSubject'), 'new-subject', { glyph: 'plus', style: 'primary' }));
  } else if (viewMode === 'roadmap') {
    body = roadmapContent(data, roadmapState, {
      switcher: taskViewSwitcher('roadmap', 'global'),
      showAddButton: true,
    });
  } else if (viewMode === 'kanban') {
    body = taskFilters(filters, undefined, { viewMode: 'kanban', scope: 'global', subjects: data.subjects }) +
      '<div id="task-list">' + kanbanBoard(data, filters) + '</div>';
  } else {
    body = taskFilters(filters, undefined, { viewMode: 'list', scope: 'global' }) +
      '<div id="task-list">' + taskList(data, filters, undefined, uiState) + '</div>';
  }
  return pageHeading(t('tasks.allTasksTitle'), t('tasks.allTasksDesc'), { art: '<span class="page-icon tone-lavender">' +
    icon('list-todo') + '</span>' }) + body;
}

function materialRows(items, data, { task, tagView = false, suffix = '' } = {}) {
  return items.map(item => {
    const isFile = item.type === 'file';
    const attachedTask = item.taskId && !task && data.tasks.find(entry => entry.id === item.taskId);
    const meta = isFile ? [item.originalName === item.title ? '' : item.originalName,
      sizeLabel(item.size), new Date(item.createdAt).toLocaleDateString(getLocale(), { month: 'short', day: 'numeric', year: 'numeric' })]
      : [new URL(item.url).hostname];
    if (attachedTask) meta.push(attachedTask.title);
    const href = isFile ? item.fileUrl : item.url;
    const titleLink = tagView ? materialUrl(item, isFile) : href;
    const queued = (data.reviewQueue ?? []).some(entry => entry.refType === item.type && entry.refId === item.id);
    return '<li class="material-row"><span class="material-icon tone-' + (isFile ? 'sage' : 'lavender') + '">' +
      icon(isFile ? 'file-text' : 'link-2') + '</span><div class="material-copy"><a id="material-' + html(item.id) + '" href="' + html(titleLink) +
      '"' + (tagView ? '' : ' target="_blank" rel="noopener noreferrer"') + '>' + html(item.title) + '</a><p>' +
      meta.filter(Boolean).map(html).join(' · ') + '</p>' +
      (tagView ? parentSubject(data.subjects.find(subject => subject.id === item.subjectId)) : '') +
      tagEditor(item, 'resources', suffix) + '</div>' + readingBadge(item) +
      (item.category ? '<span class="badge category-badge">' + html(item.category) + '</span>' : '') +
      '<div class="material-actions">' +
      '<button type="button" class="button compact-review-btn' + (queued ? ' is-queued' : '') + '" data-action="queue-material" data-id="' + html(item.id) +
      '" title="' + html(queued ? t('subject.openInReviewQueue') : t('subject.addToReviewQueue')) + '">' +
      icon('brain') + '<span>' + html(queued ? t('subject.inReviewQueue') : t('subject.addToReviewQueue')) + '</span></button>' +
      '<a class="icon-button" href="' + html(href) +
      '" target="_blank" rel="noopener noreferrer" title="' + html(t('subject.openMaterial')) + '" aria-label="' + html(t('subject.openMaterial')) + '">' + icon('external-link') + '</a>' +
      (isFile ? '<a class="button material-preview" href="' + materialUrl(item, true) + '">' + html(t('common.preview')) + '</a>' +
        '<a class="icon-button" href="' + html(href) + '?download=1" title="' + html(t('subject.downloadFile')) + '" aria-label="' + html(t('subject.downloadFile')) + '">' +
        icon('download') + '</a>' : '') +
      iconAction(t('subject.editMaterial'), 'edit-resource', 'pencil', item.id) +
      iconAction(t('subject.deleteMaterial'), 'delete-resource', 'trash-2', item.id) + '</div></li>';
  }).join('');
}

export function materialList(items, data, subject, task, { status, drawer = false } = {}) {
  const filtered = status ? items.filter(item => item.readingStatus === status) : items;
  const entries = materialRows(filtered, data, { task, suffix: drawer ? '-drawer' : '' });
  const add = action(t('subject.addMaterial'), task ? 'new-task-resource' : 'new-resource', {
    glyph: 'plus', style: 'primary', id: task?.id || subject.id,
  });
  return '<section class="detail-section"><div class="section-heading"><h2>' + html(task ? t('tasks.attachments') : t('subject.studyMaterials')) +
    '</h2>' + add + '</div>' + (status !== undefined ? '<div class="reading-tools"><label for="reading-filter">' + html(t('subject.readingStatus')) + '</label>' +
      '<select id="reading-filter">' + option('', t('subject.all'), status) + readingStatuses.map(value => option(value, readingStatusLabel(value), status)).join('') +
      '</select><span>' + html(t('subject.reviewedRatio', { done: items.filter(item => item.readingStatus === 'Reviewed').length, total: items.length })) + '</span></div>' : '') +
    (entries ? '<ul class="material-list">' + entries + '</ul>' :
      items.length ? empty('paperclip', t('subject.noFilteredMaterialsTitle'), t('subject.noFilteredMaterialsDesc')) :
        empty('paperclip', t('subject.noMaterialsTitle'), t('subject.noMaterialsDesc'))) + '</section>';
}

export function subjectPage(data, subject, tab, filters, split, uiState = {}, roadmapState = {}) {
  const tabDefs = [
    ['tasks', t('subject.tabTasks'), 'list-todo'],
    ['notes', t('subject.tabNotes'), 'notebook-pen'],
    ['materials', t('subject.tabMaterials'), 'paperclip'],
  ];
  const nav = tabDefs.map(([key, label, glyph]) =>
    '<a href="' + subjectUrl(subject.id, key) + '"' + (tab === key ? ' aria-current="page"' : '') +
      '>' + icon(glyph) + html(label) + '</a>').join('');
  const controls = '<div class="page-heading-actions">' +
    '<button type="button" class="button" data-action="edit-cover" data-id="' + html(subject.id) + '">' +
      icon('image') + '<span>' + html(subject.coverImage ? t('subject.changeCover') : t('subject.addCover')) + '</span></button>' +
    '<button type="button" class="button" data-action="save-subject-template" data-id="' + html(subject.id) +
      '" title="' + html(t('subject.saveTemplateTitle')) + '">' + icon('copy') + '<span>' + html(t('subject.saveTemplate')) + '</span></button>' +
    '<button type="button" class="button" data-graph="' + html(subject.id) +
      '">' + icon('share-2') + ' ' + html(t('notes.graphTitle')) + '</button>' +
    '<a class="button" download href="/api/subjects/' + encodeURIComponent(subject.id) + '/export-md">' +
      icon('download') + ' ' + html(t('subject.exportMd')) + '</a>' +
    action(t('subject.editSubject'), 'edit-subject', { glyph: 'pencil', id: subject.id }) + '</div>';
  const xp = computeSubjectXP(subject.id, data);
  const coverBanner = subjectCoverBanner(subject);
  const heading = coverBanner +
    pageHeading(subject.name, subject.description, { art: subjectMark(subject, 'large-mark'), controls }) +
    subjectXpHeaderBar(xp, subject.color);
  const content = {
    tasks: () => {
      const viewMode = uiState.subjectTaskView || 'list';
      if (viewMode === 'roadmap') {
        return roadmapContent(data, roadmapState, {
          fixedSubjectId: subject.id,
          switcher: taskViewSwitcher('roadmap', 'subject'),
          showAddButton: true,
        });
      }
      if (viewMode === 'kanban') {
        return taskFilters(filters, subject.id, { viewMode: 'kanban', scope: 'subject' }) +
          '<div id="task-list">' + kanbanBoard(data, filters, subject.id) + '</div>';
      }
      return taskFilters(filters, subject.id, { viewMode: 'list', scope: 'subject' }) +
        '<div id="task-list">' + taskList(data, filters, subject.id, uiState) + '</div>';
    },
    notes: () => {
      const noteQueued = (data.reviewQueue ?? []).some(entry => entry.refType === 'note' && entry.refId === subject.id);
      return '<form class="notes-panel" id="notes-form" data-id="' + html(subject.id) +
        '"><div class="notes-panel-head"><div><label for="subject-notes">' + html(t('subject.subjectNotes')) + '</label><h2>' + html(t('subject.knowledgeStudio')) + '</h2></div>' +
        '<button type="button" class="button compact-review-btn' + (noteQueued ? ' is-queued' : '') +
        '" data-action="queue-subject-note" data-id="' + html(subject.id) + '">' + icon('brain') +
        '<span>' + html(noteQueued ? t('subject.inReviewQueue') : t('subject.addToReviewQueue')) + '</span></button></div>' +
        '<div class="studio-toolbar"><div class="segmented" role="group" aria-label="' + html(t('subject.noteModeAria')) + '">' +
        '<button type="button" data-note-mode="write">' + html(t('notes.write')) + '</button><button type="button" data-note-mode="preview">' + html(t('notes.preview')) + '</button></div>' +
        '<button type="button" class="button" data-recall>' + html(t('notes.quickRecall')) + '</button></div>' +
        '<textarea id="subject-notes" name="notes" rows="12" maxlength="100000" aria-describedby="note-help" ' +
        'placeholder="' + html(t('subject.writeMarkdown')) + '">' + html(subject.notes) +
        '</textarea><article class="studio-markdown note-preview" aria-label="' + html(t('subject.notePreviewAria')) + '" hidden></article>' +
        '<div class="notes-actions"><small id="note-help"><kbd>/</kbd> · <kbd>[[</kbd> ' + html(t('subject.noteHelp')) + '</small>' +
        '<button class="button primary" type="submit">' +
        icon('check') + ' ' + html(t('notes.save')) + '</button></div></form>';
    },
    materials: () => materialList(data.resources.filter(item => item.subjectId === subject.id), data, subject, undefined,
      { status: filters.readingStatus }),
  };
  return heading + '<nav class="tabs" aria-label="' + html(t('subject.viewsAria')) + '">' + nav + '</nav>' +
    (split ? '' : content[tab]()) + backlinksFooter(data, subject);
}

export function taskPage(data, task, uiState = {}) {
  const subject = data.subjects.find(item => item.id === task.subjectId);
  const controls = '<div class="page-heading-actions">' +
    action(t('tasks.startFocus'), 'start-focus', { glyph: 'play', style: 'primary', id: task.id }) +
    action(t('tasks.editTask'), 'edit-task', { glyph: 'pencil', id: task.id }) + '</div>';
  const detail = (label, value) => '<div><dt>' + html(label) + '</dt><dd>' + value + '</dd></div>';
  const repeatValue = isRecurring(task)
    ? '<div class="task-repeat-detail">' + recurrenceBadge(task) + stopRecurrenceButton(task, true) + '</div>'
    : html(t('tasks.doesNotRepeat'));
  return pageHeading(task.title, '', { art: subjectMark(subject, 'large-mark'), controls }) +
    '<section class="task-summary"><dl class="task-facts">' + detail(t('common.subject'), subjectLabel(subject)) +
    detail(t('tasks.colStatus'), statusBadge(task.status)) + detail(t('tasks.colPriority'), priorityBadge(task.priority)) +
    detail(t('form.startDate'), html(formatDay(task.startDate))) + detail(t('tasks.colDeadline'), html(formatDay(task.deadline))) +
    detail(t('tasks.estimatedTime'), task.estimatedMinutes === null ? '—' : html(t('tasks.minUnit', { count: task.estimatedMinutes }))) +
    detail(t('tasks.recurrence'), repeatValue) +
    '</dl><div class="task-subtasks-section">' + subtaskManager(task, uiState, { heading: true }) + '</div>' +
    '<div class="task-notes"><h2>' + html(t('tasks.taskNotes')) + '</h2><p>' + html(task.notes || t('tasks.noTaskNotes')) + '</p></div>' +
    '<div class="task-tags"><h2>' + html(t('nav.tags')) + '</h2>' + tagEditor(task, 'tasks') + '</div></section>' +
    materialList(data.resources.filter(item => item.taskId === task.id), data, subject, task);
}

export function tagsPage(data, selected) {
  const counts = new Map(tagCounts(data));
  const heading = pageHeading(selected ? '#' + selected : t('tags.title'), '', {
    art: '<span class="page-icon tone-lavender">' + icon('tag') + '</span>',
  });
  const tags = counts.size ? '<nav class="global-tags" aria-label="' + html(t('tags.workspaceTagsAria')) + '">' + tagLinks([...counts.keys()], counts) + '</nav>' :
    empty('tag', t('tags.noTagsTitle'), t('tags.noTagsDesc'));
  if (!selected) return heading + tags;
  const tasks = data.tasks.filter(task => task.tags.includes(selected));
  const links = data.resources.filter(item => item.type === 'link' && item.tags.includes(selected));
  const files = data.resources.filter(item => item.type === 'file' && item.tags.includes(selected));
  const group = (label, rows) => rows ? '<section class="detail-section"><div class="section-heading"><h2>' + html(label) +
    '</h2></div><ul class="material-list">' + rows + '</ul></section>' : '';
  const taskRows = tasks.map(item => '<li class="material-row tagged-task"><span class="material-icon tone-gray">' + icon('list-todo') +
    '</span><div class="material-copy"><a href="#/tasks/' + html(item.id) + '">' + html(item.title) + '</a>' +
    parentSubject(data.subjects.find(subject => subject.id === item.subjectId)) + tagEditor(item, 'tasks') + '</div>' +
    statusBadge(item.status) + '</li>').join('');
  return heading + tags + (counts.has(selected) ? group(t('tags.tasksHeading'), taskRows) + group(t('common.links'), materialRows(links, data, { tagView: true })) +
    group(t('common.files'), materialRows(files, data, { tagView: true })) : counts.size ?
      empty('tag', t('tags.nothingUsesTag'), t('tags.nothingUsesTagDesc')) : '');
}

export function backupRows(backups) {
  if (!backups.length) return '<div class="setting-row"><p>' + html(t('settings.noSnapshots')) + '</p></div>';
  const labels = {
    daily: t('settings.snapshotDaily'),
    manual: t('settings.snapshotManual'),
    'pre-restore': t('settings.snapshotSafety'),
  };
  return backups.map(({ filename, size, createdAt, kind }) => {
    return '<div class="setting-row backup-row"><div><h3>' + html(filename) + '</h3><p>' + html(labels[kind] || kind) + ' · ' +
      '<time datetime="' + html(createdAt) + '">' + html(new Date(createdAt).toLocaleString(getLocale())) + '</time> · ' +
      html(sizeLabel(size)) + '</p></div><div class="page-heading-actions">' +
      '<a class="button" download href="/api/backups/' + encodeURIComponent(filename) + '/download">' + icon('download') +
      ' ' + html(t('common.download')) + '</a>' + action(t('common.restore'), 'restore-snapshot', { id: filename }) + '</div></div>';
  }).join('');
}

export function settingsPage(settings) {
  const capacity = settings.dailyCapacityMinutes ?? 240;
  const lang = settings.language || getLanguage();
  return pageHeading(t('settings.title'), t('settings.subtitle'), {
    art: '<span class="page-icon tone-gray">' + icon('settings') + '</span>',
  }) + '<section class="setting-section"><h2>' + html(t('settings.languageSection')) + '</h2><div class="setting-panel"><div class="setting-row">' +
    '<div><h3>' + html(t('settings.languageTitle')) + '</h3><p>' + html(t('settings.languageDesc')) + '</p></div>' +
    '<div class="segmented" role="group" aria-label="' + html(t('settings.languageTitle')) + '">' +
      '<button type="button" data-action="set-language" data-id="en" aria-pressed="' + (lang === 'en') + '">' + html(t('settings.langEn')) + '</button>' +
      '<button type="button" data-action="set-language" data-id="vi" aria-pressed="' + (lang === 'vi') + '">' + html(t('settings.langVi')) + '</button>' +
    '</div></div></div></section>' +
    '<section class="setting-section"><h2>' + html(t('appearance.titleFull')) + '</h2><div class="setting-panel setting-appearance-panel">' +
    appearanceControlsMarkup(settings, { compact: false }) +
    '</div></section>' +
    '<section class="setting-section"><h2>' + html(t('settings.planningSection')) + '</h2><div class="setting-panel"><div class="setting-row">' +
    '<div><h3>' + html(t('settings.capacityTitle')) + '</h3><p>' + html(t('settings.capacityDesc', { duration: durationLabel(capacity) })) + '</p></div>' +
    '<form class="capacity-inline-form" data-capacity-form>' +
    '<label for="settings-capacity-input" class="sr-only">' + html(t('settings.capacityTitle')) + '</label>' +
    '<input id="settings-capacity-input" name="dailyCapacityMinutes" type="number" min="1" max="1440" step="15" value="' +
    html(capacity) + '" required><span class="capacity-unit">' + html(t('settings.capacityUnit')) + '</span>' +
    '<button type="submit" class="button primary compact-btn">' + html(t('common.save')) + '</button></form></div><div class="setting-row">' +
    '<div><h3>' + html(t('settings.calendarTitle')) + '</h3><p>' + html(t('settings.calendarDesc')) + '</p></div>' +
    action(t('common.exportCalendar'), 'export-calendar', { glyph: 'calendar-days' }) + '</div></div></section>' +
    '<section class="setting-section"><h2>' + html(t('settings.backupsSection')) + '</h2><div class="setting-panel"><div class="setting-row">' +
    '<div><h3>' + html(t('settings.localSnapshots')) + '</h3><p>' + html(t('settings.localSnapshotsDesc')) + '</p></div>' +
    action(t('settings.backupNow'), 'backup-now', { glyph: 'plus' }) + '</div><div class="setting-row">' +
    '<div><h3><label for="backup-retention">' + html(t('settings.retentionTitle')) + '</label></h3><p>' + html(t('settings.retentionDesc')) + '</p></div>' +
    '<form id="backup-retention-form" class="capacity-inline-form"><input id="backup-retention" name="days" type="number" ' +
    'min="1" step="1" required value="' + html(settings.backupRetentionDays) + '"><button class="button" type="submit">' + html(t('common.save')) + '</button></form></div>' +
    '<div id="backup-list" aria-live="polite"><div class="setting-row"><p>' + html(t('settings.loadingSnapshots')) + '</p></div></div></div></section>' +
    '<section class="setting-section"><h2>' + html(t('settings.portableSection')) + '</h2><div class="setting-panel"><div class="setting-row">' +
    '<div><h3>' + html(t('settings.exportWorkspace')) + '</h3><p>' + html(t('settings.exportWorkspaceDesc')) + '</p></div>' +
    action(t('settings.exportJson'), 'export', { glyph: 'download' }) + '</div><div class="setting-row">' +
    '<div><h3>' + html(t('settings.restoreWorkspaceTitle')) + '</h3><p>' + html(t('settings.restoreWorkspaceDesc')) + '</p></div>' +
    action(t('settings.importJson'), 'import', { glyph: 'upload' }) + '</div></div></section>' +
    '<section class="setting-section"><h2>' + html(t('settings.workspaceDataSection')) + '</h2><div class="setting-panel"><div class="setting-row">' +
    '<div><h3>' + html(t('settings.sampleTitle')) + '</h3><p>' + html(t('settings.sampleDesc')) + '</p></div>' +
    action(t('settings.loadSample'), 'sample-workspace') + '</div><div class="setting-row">' +
    '<div><h3>' + html(t('settings.startFreshTitle')) + '</h3><p>' + html(t('settings.startFreshDesc')) + '</p></div>' +
    action(t('settings.resetWorkspace'), 'reset-workspace', { style: 'danger-text' }) + '</div></div></section>';
}
