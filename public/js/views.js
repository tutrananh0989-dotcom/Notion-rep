import {
  appearanceControlsMarkup, dashboardCardCover, subjectCoverBanner, subjectXpHeaderBar,
} from './appearance.js';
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
  return '<input class="task-check" type="checkbox" data-toggle-task="' + html(task.id) + '"' +
    (task.status === 'Done' ? ' checked' : '') + ' aria-label="Mark ' + html(task.title) +
    (task.status === 'Done' ? ' incomplete' : ' complete') + '">';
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
    '<div class="card-top-right"><span class="badge card-level-pill" title="' + xp.totalXP + ' XP · ' + xp.xpRemaining + ' XP to Lv. ' + (xp.level + 1) +
    '">Lv. ' + xp.level + '</span><span class="card-arrow">' + icon('arrow-up-right') + '</span></div></div><h3>' +
    html(subject.name) + '</h3><p class="card-description">' + html(subject.description || 'No description') +
    '</p><div class="card-progress"><span>Progress</span><strong>' + progress +
    '%</strong></div><progress max="100" value="' + progress + '" aria-label="Task completion"></progress>' +
    '<div class="card-footer"><span>' + icon('circle-check') + completed + '/' + tasks.length + ' tasks done</span><span>' +
    icon('calendar-days') + upcoming + ' upcoming</span></div></div></a></article>';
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
    '<svg viewBox="0 0 108 108" class="goal-ring-svg" role="img" aria-label="' + percent + '% of study goal completed">' +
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
    ? '<span class="badge goal-reached-badge">' + icon('circle-check') + '<span>Goal Reached</span></span>'
    : '<span class="study-muted">' + html(durationLabel(goal.remaining)) + ' remaining</span>';

  if (compact) {
    return '<section class="dashboard-goals" aria-label="Study goal progress">' +
      '<div class="study-panel dashboard-goal-card">' +
        goalRingSvg(daily.percent, daily.clampedPercent, 'sage', true) +
        '<div class="goal-ring-copy"><div class="goal-ring-title"><strong>Today’s Goal</strong>' + statusCopy(daily) + '</div>' +
        '<p class="goal-ring-numbers">' + html(durationLabel(daily.logged)) + ' <span>/ ' + html(durationLabel(daily.goal)) + '</span></p></div>' +
      '</div>' +
      '<div class="study-panel dashboard-goal-card">' +
        goalRingSvg(weekly.percent, weekly.clampedPercent, 'lavender', true) +
        '<div class="goal-ring-copy"><div class="goal-ring-title"><strong>This Week’s Goal</strong>' + statusCopy(weekly) + '</div>' +
        '<p class="goal-ring-numbers">' + html(durationLabel(weekly.logged)) + ' <span>/ ' + html(durationLabel(weekly.goal)) + '</span></p>' +
        '<a class="text-link goal-mini-link" href="#/analytics">Analytics &amp; goals ' + icon('arrow-right') + '</a></div>' +
      '</div>' +
    '</section>';
  }

  const editForm = editing
    ? '<form class="goal-inline-form" data-goals-form>' +
        '<label class="field"><span>Daily goal (minutes)</span>' +
          '<input id="inline-goal-daily" name="dailyMinutes" type="number" min="1" max="1440" step="5" value="' + daily.goal + '" required></label>' +
        '<label class="field"><span>Weekly goal (minutes)</span>' +
          '<input id="inline-goal-weekly" name="weeklyMinutes" type="number" min="1" max="10080" step="15" value="' + weekly.goal + '" required></label>' +
        '<div class="goal-inline-actions">' +
          '<button type="submit" class="button primary">Save goals</button>' +
          '<button type="button" class="button" data-action="cancel-edit-goals">Cancel</button>' +
        '</div>' +
      '</form>'
    : '';

  return '<section class="study-panel study-goals-panel" aria-labelledby="study-goals-heading">' +
    '<div class="study-panel-heading">' +
      '<div><h2 id="study-goals-heading">Study Goals</h2><p class="study-muted">Daily target &amp; ISO week (' + html(weekly.weekLabel) + ')</p></div>' +
      (editing ? '' : action('Edit Goals', 'edit-study-goals', { glyph: 'pencil' })) +
    '</div>' +
    editForm +
    '<div class="study-goals-grid">' +
      '<div class="goal-ring-card' + (daily.reached ? ' is-reached' : '') + '">' +
        goalRingSvg(daily.percent, daily.clampedPercent, 'sage') +
        '<div class="goal-ring-copy">' +
          '<h3>Today’s Goal</h3>' +
          '<p class="goal-ring-numbers">' + html(durationLabel(daily.logged)) + ' <span>of ' + html(durationLabel(daily.goal)) + '</span></p>' +
          statusCopy(daily) +
        '</div>' +
      '</div>' +
      '<div class="goal-ring-card' + (weekly.reached ? ' is-reached' : '') + '">' +
        goalRingSvg(weekly.percent, weekly.clampedPercent, 'lavender') +
        '<div class="goal-ring-copy">' +
          '<h3>This Week’s Goal</h3>' +
          '<p class="goal-ring-numbers">' + html(durationLabel(weekly.logged)) + ' <span>of ' + html(durationLabel(weekly.goal)) + '</span></p>' +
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
  const today = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  const cards = data.subjects.map(subject => dashboardCard(subject,
    data.tasks.filter(task => task.subjectId === subject.id), data));
  const newSubjectBtn = '<button type="button" class="button primary new-subject-dropdown-btn" data-action="new-subject" aria-haspopup="menu" aria-expanded="false">' +
    icon('plus') + '<span>New subject</span>' + icon('chevron-down') + '</button>';
  const subjectHeaderTools = '<div class="subject-section-tools">' +
    '<button type="button" class="button" data-action="open-templates">' + icon('layout-template') + '<span>Templates</span></button>' +
    newSubjectBtn +
  '</div>';

  return milestonesWidget(data) +
    '<section class="hero" aria-labelledby="dashboard-title"><div class="hero-art" aria-hidden="true"></div>' +
    '<div class="hero-content"><div class="hero-date">' + icon('calendar-days') + html(today) +
    '</div><h1 id="dashboard-title">Study Dashboard</h1><p>Organize your subjects, tasks, and study materials.</p></div></section>' +
    '<section class="metrics" aria-label="Workspace overview">' +
    metric('book-open', 'sage', data.subjects.length, 'Subjects') +
    metric('list-todo', 'lavender', openTasks.length, 'Open tasks') +
    metric('calendar-days', 'peach', data.tasks.filter(soon).length, 'Due in the next 7 days') +
    '</section>' +
    studyGoalRings(data, { compact: true }) +
    '<section class="dashboard-section" aria-labelledby="subject-heading"><div class="section-heading">' +
    '<h2 id="subject-heading">My subjects</h2>' + subjectHeaderTools +
    '</div>' + (cards.length ? '<div class="subject-grid">' + cards.join('') + '</div>' :
      empty('book-open', 'No subjects yet', 'Create a blank subject or start from a reusable template.',
        newSubjectBtn)) +
    '</section><section class="dashboard-section" aria-labelledby="upcoming-heading"><div class="section-heading">' +
    '<h2 id="upcoming-heading">Upcoming deadlines</h2><a href="#/tasks" class="text-link">View all tasks ' +
    icon('arrow-right') + '</a></div>' +
    (upcoming.length ? '<div class="table-frame"><table class="task-table dashboard-table">' +
      '<thead><tr><th scope="col">Task</th><th scope="col">Subject</th><th scope="col">Priority</th><th scope="col">Due date</th></tr></thead><tbody>' +
      upcoming.map(task => {
        const subject = data.subjects.find(item => item.id === task.subjectId);
        return '<tr><td>' + taskTitle(task, subject) + '</td><td>' + subjectLabel(subject) + '</td><td>' +
          priorityBadge(task.priority) + '</td><td class="date-cell">' + html(dueLabel(task.deadline)) + '</td></tr>';
      }).join('') +
      '</tbody></table></div>' : empty('calendar-days', 'No upcoming deadlines', 'Tasks with future deadlines appear here.')) +
    '</section>';
}

export function pageHeading(title, description, { art = '', controls = '' } = {}) {
  return '<div class="page-heading"><div class="page-heading-copy">' + art + '<div><h1>' + html(title) +
    '</h1>' + (description ? '<p>' + html(description) + '</p>' : '') + '</div></div>' + controls + '</div>';
}

function taskFilters(filters, subjectId, { viewMode = 'list', scope = 'global', subjects = [] } = {}) {
  const isKanban = viewMode === 'kanban';
  const subjectFilter = isKanban && !subjectId
    ? '<div class="filter-select"><select id="kanban-subject" aria-label="Subject">' +
        option('', 'All subjects', filters.kanbanSubjectId || '') +
        subjects.map(sub => option(sub.id, sub.name, filters.kanbanSubjectId || '')).join('') +
      '</select></div>'
    : '';
  const statusFilter = isKanban
    ? ''
    : '<div class="filter-select"><select id="task-status" aria-label="Status">' +
        option('', 'All statuses', filters.status) + statuses.map(status => option(status, status, filters.status)).join('') +
      '</select></div>';
  return '<div class="task-tools">' +
    taskViewSwitcher(viewMode, scope) +
    '<label class="filter-search">' + icon('search') +
    '<span class="sr-only">Search tasks</span><input type="search" id="task-search" placeholder="Search tasks…" value="' +
    html(filters.search) + '"></label>' +
    subjectFilter +
    statusFilter +
    '<div class="filter-select"><select id="task-priority" aria-label="Priority">' +
    option('', 'All priorities', filters.priority) + priorities.map(priority => option(priority, priority, filters.priority)).join('') +
    '</select></div><div class="task-tools-action">' + action('New task', 'new-task', { glyph: 'plus', style: 'primary', id: subjectId }) +
    '</div></div>';
}

export function taskList(data, filters, subjectId, uiState = {}) {
  const rawTasks = data.tasks.filter(task => !subjectId || task.subjectId === subjectId);
  const search = filters.search.trim().toLowerCase();
  const tasks = rawTasks.filter(task => (!filters.status || task.status === filters.status) &&
    (!filters.priority || task.priority === filters.priority) &&
    (!search || (task.title + '\n' + task.notes).toLowerCase().includes(search)));
  if (!rawTasks.length) return empty('list-todo', 'No tasks yet', 'Create a task to start tracking your study work.');
  if (!tasks.length) return empty('search', 'No matching tasks', 'Try different search terms or clear your filters.',
    action('Clear filters', 'clear-filters'));
  const colCount = subjectId ? 5 : 6;
  return '<div class="table-frame"><table class="task-table"><thead><tr><th scope="col">Task</th>' +
    (subjectId ? '' : '<th scope="col">Subject</th>') +
    '<th scope="col">Status</th><th scope="col">Priority</th><th scope="col">Deadline</th><th scope="col"><span class="sr-only">Actions</span></th>' +
    '</tr></thead><tbody>' + tasks.map(task => {
      const overdue = task.status !== 'Done' && task.deadline && task.deadline < dateKey();
      const expanded = Boolean(uiState.expandedSubtasks?.has(task.id));
      return '<tr' + (expanded ? ' class="task-row-expanded"' : '') + '><td>' +
        taskTitle(task, undefined, { showSubtaskToggle: true, expanded }) + '</td>' +
        (subjectId ? '' : '<td>' + subjectLabel(data.subjects.find(subject => subject.id === task.subjectId)) + '</td>') +
        '<td>' + statusBadge(task.status) + '</td><td>' + priorityBadge(task.priority) + '</td><td class="date-cell' +
        (overdue ? ' overdue' : '') + '">' + html(dueLabel(task.deadline)) + (overdue ? '<span class="sr-only"> overdue</span>' : '') +
        '</td><td class="row-actions">' +
        iconAction('Start Focus', 'start-focus', 'play', task.id) +
        iconAction('Task drawer', 'open-roadmap-task', 'notebook-pen', task.id) +
        iconAction('Edit task', 'edit-task', 'pencil', task.id) +
        iconAction('Delete task', 'delete-task', 'trash-2', task.id) + '</td></tr>' +
        (expanded ? '<tr class="task-subtask-row"><td colspan="' + colCount + '">' + subtaskManager(task, uiState) + '</td></tr>' : '');
    }).join('') + '</tbody></table></div>';
}

export function allTasks(data, filters, uiState = {}, roadmapState = {}) {
  const viewMode = uiState.globalTaskView || 'list';
  let body;
  if (!data.subjects.length) {
    body = empty('book-open', 'Create a subject first', 'Each task belongs to a subject.',
      action('New subject', 'new-subject', { glyph: 'plus', style: 'primary' }));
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
  return pageHeading('All Tasks', 'Search, filter, and organize tasks across your subjects.', { art: '<span class="page-icon tone-lavender">' +
    icon('list-todo') + '</span>' }) + body;
}

function materialRows(items, data, { task, tagView = false, suffix = '' } = {}) {
  return items.map(item => {
    const isFile = item.type === 'file';
    const attachedTask = item.taskId && !task && data.tasks.find(entry => entry.id === item.taskId);
    const meta = isFile ? [item.originalName === item.title ? '' : item.originalName,
      sizeLabel(item.size), new Date(item.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })]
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
      '" title="' + (queued ? 'Open in Review Queue' : 'Add to Review Queue') + '">' +
      icon('brain') + '<span>' + (queued ? 'In Review Queue' : 'Add to Review Queue') + '</span></button>' +
      '<a class="icon-button" href="' + html(href) +
      '" target="_blank" rel="noopener noreferrer" title="Open material" aria-label="Open material">' + icon('external-link') + '</a>' +
      (isFile ? '<a class="button material-preview" href="' + materialUrl(item, true) + '">Preview</a>' +
        '<a class="icon-button" href="' + html(href) + '?download=1" title="Download file" aria-label="Download file">' +
        icon('download') + '</a>' : '') +
      iconAction('Edit material', 'edit-resource', 'pencil', item.id) +
      iconAction('Delete material', 'delete-resource', 'trash-2', item.id) + '</div></li>';
  }).join('');
}

export function materialList(items, data, subject, task, { status, drawer = false } = {}) {
  const filtered = status ? items.filter(item => item.readingStatus === status) : items;
  const entries = materialRows(filtered, data, { task, suffix: drawer ? '-drawer' : '' });
  const add = action('Add material', task ? 'new-task-resource' : 'new-resource', {
    glyph: 'plus', style: 'primary', id: task?.id || subject.id,
  });
  return '<section class="detail-section"><div class="section-heading"><h2>' + (task ? 'Attachments' : 'Study materials') +
    '</h2>' + add + '</div>' + (status !== undefined ? '<div class="reading-tools"><label for="reading-filter">Reading status</label>' +
      '<select id="reading-filter">' + option('', 'All', status) + readingStatuses.map(value => option(value, value, status)).join('') +
      '</select><span>' + items.filter(item => item.readingStatus === 'Reviewed').length + ' / ' + items.length + ' reviewed</span></div>' : '') +
    (entries ? '<ul class="material-list">' + entries + '</ul>' :
      items.length ? empty('paperclip', 'No materials in this status', 'Choose another reading status to see more materials.') :
        empty('paperclip', 'No materials yet', 'Add a web link or upload a file.')) + '</section>';
}

export function subjectPage(data, subject, tab, filters, split, uiState = {}, roadmapState = {}) {
  const nav = ['Tasks', 'Notes', 'Materials'].map(label => {
    const key = label.toLowerCase();
    const glyph = { tasks: 'list-todo', notes: 'notebook-pen', materials: 'paperclip' }[key];
    return '<a href="' + subjectUrl(subject.id, key) + '"' + (tab === key ? ' aria-current="page"' : '') +
      '>' + icon(glyph) + html(label) + '</a>';
  }).join('');
  const controls = '<div class="page-heading-actions">' +
    '<button type="button" class="button" data-action="edit-cover" data-id="' + html(subject.id) + '">' +
      icon('image') + '<span>' + (subject.coverImage ? 'Change Cover' : 'Add Cover') + '</span></button>' +
    '<button type="button" class="button" data-action="save-subject-template" data-id="' + html(subject.id) +
      '" title="Save this subject’s notes and task structure as a reusable template">' + icon('copy') + '<span>Save as Template</span></button>' +
    '<button type="button" class="button" data-graph="' + html(subject.id) +
      '">' + icon('share-2') + ' Knowledge Graph</button>' +
    '<a class="button" download href="/api/subjects/' + encodeURIComponent(subject.id) + '/export-md">' +
      icon('download') + ' Export .md</a>' +
    action('Edit subject', 'edit-subject', { glyph: 'pencil', id: subject.id }) + '</div>';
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
        '"><div class="notes-panel-head"><div><label for="subject-notes">Subject notes</label><h2>Knowledge Studio</h2></div>' +
        '<button type="button" class="button compact-review-btn' + (noteQueued ? ' is-queued' : '') +
        '" data-action="queue-subject-note" data-id="' + html(subject.id) + '">' + icon('brain') +
        '<span>' + (noteQueued ? 'In Review Queue' : 'Add to Review Queue') + '</span></button></div>' +
        '<div class="studio-toolbar"><div class="segmented" role="group" aria-label="Note mode">' +
        '<button type="button" data-note-mode="write">Write</button><button type="button" data-note-mode="preview">Preview</button></div>' +
        '<button type="button" class="button" data-recall>Quick Recall</button></div>' +
        '<textarea id="subject-notes" name="notes" rows="12" maxlength="100000" aria-describedby="note-help" ' +
        'placeholder="Write in Markdown…">' + html(subject.notes) +
        '</textarea><article class="studio-markdown note-preview" aria-label="Note preview" hidden></article>' +
        '<div class="notes-actions"><small id="note-help"><kbd>/</kbd> commands · <kbd>[[</kbd> workspace links</small>' +
        '<button class="button primary" type="submit">' +
        icon('check') + ' Save notes</button></div></form>';
    },
    materials: () => materialList(data.resources.filter(item => item.subjectId === subject.id), data, subject, undefined,
      { status: filters.readingStatus }),
  };
  return heading + '<nav class="tabs" aria-label="Subject views">' + nav + '</nav>' +
    (split ? '' : content[tab]()) + backlinksFooter(data, subject);
}

export function taskPage(data, task, uiState = {}) {
  const subject = data.subjects.find(item => item.id === task.subjectId);
  const controls = '<div class="page-heading-actions">' +
    action('Start Focus', 'start-focus', { glyph: 'play', style: 'primary', id: task.id }) +
    action('Edit task', 'edit-task', { glyph: 'pencil', id: task.id }) + '</div>';
  const detail = (label, value) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>';
  const repeatValue = isRecurring(task)
    ? '<div class="task-repeat-detail">' + recurrenceBadge(task) + stopRecurrenceButton(task, true) + '</div>'
    : 'Does not repeat';
  return pageHeading(task.title, '', { art: subjectMark(subject, 'large-mark'), controls }) +
    '<section class="task-summary"><dl class="task-facts">' + detail('Subject', subjectLabel(subject)) +
    detail('Status', statusBadge(task.status)) + detail('Priority', priorityBadge(task.priority)) +
    detail('Start date', html(formatDay(task.startDate))) + detail('Deadline', html(formatDay(task.deadline))) +
    detail('Estimated time', task.estimatedMinutes === null ? '—' : task.estimatedMinutes + ' min') +
    detail('Recurrence', repeatValue) +
    '</dl><div class="task-subtasks-section">' + subtaskManager(task, uiState, { heading: true }) + '</div>' +
    '<div class="task-notes"><h2>Notes</h2><p>' + html(task.notes || 'No notes yet.') + '</p></div>' +
    '<div class="task-tags"><h2>Tags</h2>' + tagEditor(task, 'tasks') + '</div></section>' +
    materialList(data.resources.filter(item => item.taskId === task.id), data, subject, task);
}

export function tagsPage(data, selected) {
  const counts = new Map(tagCounts(data));
  const heading = pageHeading(selected ? '#' + selected : 'Tags', '', {
    art: '<span class="page-icon tone-lavender">' + icon('tag') + '</span>',
  });
  const tags = counts.size ? '<nav class="global-tags" aria-label="Workspace tags">' + tagLinks([...counts.keys()], counts) + '</nav>' :
    empty('tag', 'No tags yet', 'Add a tag to a task or material to find it here.');
  if (!selected) return heading + tags;
  const tasks = data.tasks.filter(task => task.tags.includes(selected));
  const links = data.resources.filter(item => item.type === 'link' && item.tags.includes(selected));
  const files = data.resources.filter(item => item.type === 'file' && item.tags.includes(selected));
  const group = (label, rows) => rows ? '<section class="detail-section"><div class="section-heading"><h2>' + label +
    '</h2></div><ul class="material-list">' + rows + '</ul></section>' : '';
  const taskRows = tasks.map(item => '<li class="material-row tagged-task"><span class="material-icon tone-gray">' + icon('list-todo') +
    '</span><div class="material-copy"><a href="#/tasks/' + html(item.id) + '">' + html(item.title) + '</a>' +
    parentSubject(data.subjects.find(subject => subject.id === item.subjectId)) + tagEditor(item, 'tasks') + '</div>' +
    statusBadge(item.status) + '</li>').join('');
  return heading + tags + (counts.has(selected) ? group('Tasks', taskRows) + group('Links', materialRows(links, data, { tagView: true })) +
    group('Files', materialRows(files, data, { tagView: true })) : counts.size ?
      empty('tag', 'Nothing uses this tag', 'Choose another tag to see its items.') : '');
}

export function backupRows(backups) {
  if (!backups.length) return '<div class="setting-row"><p>No snapshots saved yet.</p></div>';
  const labels = { daily: 'Daily', manual: 'Manual', 'pre-restore': 'Before restore' };
  return backups.map(({ filename, size, createdAt, kind }) => {
    return '<div class="setting-row backup-row"><div><h3>' + html(filename) + '</h3><p>' + labels[kind] + ' · ' +
      '<time datetime="' + html(createdAt) + '">' + html(new Date(createdAt).toLocaleString()) + '</time> · ' +
      html(sizeLabel(size)) + '</p></div><div class="page-heading-actions">' +
      '<a class="button" download href="/api/backups/' + encodeURIComponent(filename) + '/download">' + icon('download') +
      ' Download</a>' + action('Restore', 'restore-snapshot', { id: filename }) + '</div></div>';
  }).join('');
}

export function settingsPage(settings) {
  const capacity = settings.dailyCapacityMinutes ?? 240;
  return pageHeading('Settings', 'Manage how your workspace looks and back up your data.', {
    art: '<span class="page-icon tone-gray">' + icon('settings') + '</span>',
  }) + '<section class="setting-section"><h2>Appearance &amp; Typography</h2><div class="setting-panel setting-appearance-panel">' +
    appearanceControlsMarkup(settings, { compact: false }) +
    '</div></section>' +
    '<section class="setting-section"><h2>Planning &amp; workload</h2><div class="setting-panel"><div class="setting-row">' +
    '<div><h3>Daily workload capacity</h3><p>Target daily study capacity (' + html(durationLabel(capacity)) + ') used by the 7-day Workload Radar.</p></div>' +
    '<form class="capacity-inline-form" data-capacity-form>' +
    '<label for="settings-capacity-input" class="sr-only">Daily workload capacity in minutes</label>' +
    '<input id="settings-capacity-input" name="dailyCapacityMinutes" type="number" min="1" max="1440" step="15" value="' +
    html(capacity) + '" required><span class="capacity-unit">min</span>' +
    '<button type="submit" class="button primary compact-btn">Save</button></form></div><div class="setting-row">' +
    '<div><h3>Calendar export</h3><p>Download active task deadlines and your daily time blocks as an .ics file for Google or Apple Calendar. Re-importing updates existing events instead of duplicating them.</p></div>' +
    action('Export Calendar (.ics)', 'export-calendar', { glyph: 'calendar-days' }) + '</div></div></section>' +
    '<section class="setting-section"><h2>Backups &amp; Data Safety</h2><div class="setting-panel"><div class="setting-row">' +
    '<div><h3>Local snapshots</h3><p>Save a copy now, or restore a previous workspace and its local files.</p></div>' +
    action('Backup Now', 'backup-now', { glyph: 'plus' }) + '</div><div class="setting-row">' +
    '<div><h3><label for="backup-retention">Daily backups to keep</label></h3><p>Manual and pre-restore snapshots are kept separately.</p></div>' +
    '<form id="backup-retention-form" class="capacity-inline-form"><input id="backup-retention" name="days" type="number" ' +
    'min="1" step="1" required value="' + html(settings.backupRetentionDays) + '"><button class="button" type="submit">Save</button></form></div>' +
    '<div id="backup-list" aria-live="polite"><div class="setting-row"><p>Loading snapshots…</p></div></div></div></section>' +
    '<section class="setting-section"><h2>Portable backup</h2><div class="setting-panel"><div class="setting-row">' +
    '<div><h3>Export workspace</h3><p>Download a JSON backup of your workspace, including study history and uploaded files.</p></div>' +
    action('Export JSON', 'export', { glyph: 'download' }) + '</div><div class="setting-row">' +
    '<div><h3>Restore workspace</h3><p>Choose a JSON backup to replace the current workspace.</p></div>' +
    action('Import JSON', 'import', { glyph: 'upload' }) + '</div></div></section>' +
    '<section class="setting-section"><h2>Workspace data</h2><div class="setting-panel"><div class="setting-row">' +
    '<div><h3>Sample workspace</h3><p>Explore a sample Inbox, tagged study materials, a roadmap, and 30 days of study history.</p></div>' +
    action('Load Sample Workspace', 'sample-workspace') + '</div><div class="setting-row">' +
    '<div><h3>Start fresh</h3><p>Clear workspace data and restore default settings.</p></div>' +
    action('Reset Workspace', 'reset-workspace', { style: 'danger-text' }) + '</div></div></section>';
}
