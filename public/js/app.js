import { exportBackup, exportCalendar, importBackup, request, softDelete } from './api.js';
import { createAnalytics } from './analytics.js';
import { createAppearanceController, createCoverController } from './appearance.js';
import { setupCommands } from './commands.js';
import { createFocusStudio } from './focus.js';
import { closeEditor, importForm, materialForm, openEditor, parseTaskForm, subjectForm, taskForm } from './forms.js';
import { getLanguage, setLanguage, t } from './i18n.js';
import { captureBar, createInbox, inboxPage } from './inbox.js';
import { createKanbanController, kanbanBoard } from './kanban.js';
import { normalizeTag, readingStatuses } from './knowledge.js';
import { tagCounts, tagEditor } from './knowledge-ui.js';
import { milestoneForm, milestonesManagerMarkup } from './milestones.js';
import { createPreview } from './preview.js';
import { createNoteStudio } from './note-studio.js';
import { createReviewActions, dueReviewCount, reviewPage } from './review.js';
import { roadmapDrawer, roadmapDrawerMeta, roadmapPage, roadmapTasks } from './roadmap.js';
import { createScheduleController } from './schedule.js';
import { createTemplatesController } from './templates.js';
import { createTrashController, trashPage } from './trash.js';
import { subtaskManager, todayActionCount, todayPage } from './today.js';
import { action, dateKey, empty, hideToast, html, icon, iconAction, notify, notifyDeleted, refreshIcons, subjectMark, subjectUrl } from './ui.js';
import { allTasks, backupRows, dashboard, materialList, settingsPage, subjectPage, tagsPage, taskList, taskPage } from './views.js';

const main = document.querySelector('main');
const subjectNav = document.querySelector('#subject-nav');
const breadcrumbs = document.querySelector('#breadcrumbs');
const topbarActions = document.querySelector('#topbar-actions');
const sidebarButton = document.querySelector('.sidebar-toggle');
const drawer = document.querySelector('#roadmap-drawer');
const mobile = matchMedia('(max-width: 900px)');
const filters = { search: '', status: '', priority: '', readingStatus: '', kanbanSubjectId: '' };
const expandedSubtasks = new Set();
const uiState = {
  expandedSubtasks,
  editingSubtaskId: '',
  todayRadarDay: '',
  editingCapacity: false,
  todayTab: 'overview',
  scheduleDate: '',
  globalTaskView: 'list',
  subjectTaskView: 'list',
};
const roadmap = {
  subjectId: '', mode: 'auto', view: 'timeline', scale: 'week', adding: false,
  selectedDay: '', expandedSubtasks, editingSubtaskId: '', editingCapacity: false,
};
let data;
let sidebarOpen = false;
let writes = Promise.resolve();
let drawerReturnFocus;
let drawerMaterialMarkup;
let drawerSubtaskMarkup;
let drawerMetaMarkup;
let dragRow;
let dropRow;
const focus = createFocusStudio({ main, getData: () => data, mutate, notify });
const analytics = createAnalytics({ main, getData: () => data, mutate, render, notify });
const preview = createPreview({ main, getData: () => data, mutate });
const studio = createNoteStudio({ getData: () => data, mutate, flushSplit: preview.flush });
const inboxActions = createInbox({ getData: () => data, mutate, openSubjectForm: editSubject, flushNotes: preview.flush });
const reviewActions = createReviewActions({ getData: () => data, mutate, notify, openSubjectForm: editSubject });
const schedule = createScheduleController({
  main, getData: () => data, uiState, mutate, notify, render, startTaskFocus, startSubjectFocus,
});
createKanbanController({ main, getData: () => data, mutate, notify });
const templates = createTemplatesController({
  getData: () => data, mutate, notify, openBlankSubject: () => editSubject(),
});
const appearance = createAppearanceController({
  getData: () => data,
  setSettings,
  onAppearanceChange: () => focus.syncTheme(),
});
const covers = createCoverController({ getData: () => data, mutate, notify });
const trashActions = createTrashController({ getData: () => data, mutate, notify });
const workspaceChanges = typeof BroadcastChannel === 'function' ? new BroadcastChannel('study-desk.workspace') : null;
workspaceChanges?.addEventListener('message', () => load());

function route() {
  const [section, id, tab, materialId, mode] = location.hash.slice(1).split('/').filter(Boolean);
  if (section === 'today') {
    return { section: 'today', todayTab: id === 'schedule' ? 'schedule' : 'overview' };
  }
  if (section === 'subjects') {
    return { section, id, tab: ['notes', 'materials'].includes(tab) ? tab : 'tasks', materialId, preview: mode === 'preview' };
  }
  if (section === 'tags') {
    try { return { section, tag: id ? decodeURIComponent(id) : '' }; }
    catch { return { section, tag: '' }; }
  }
  if (section === 'tasks' && id) return { section: 'task', id };
  if (['tasks', 'roadmap', 'focus', 'review', 'analytics', 'settings', 'inbox', 'trash'].includes(section)) return { section };
  return { section: 'dashboard' };
}

function syncSidebar() {
  const collapsed = Boolean(data?.settings.sidebarCollapsed);
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  document.body.classList.toggle('mobile-nav-open', mobile.matches && sidebarOpen);
  sidebarButton.setAttribute('aria-expanded', String(mobile.matches ? sidebarOpen : !collapsed));
  document.querySelector('#sidebar').inert = mobile.matches && !sidebarOpen;
}

function syncTagOptions(input) {
  const prefix = input?.matches('.tag-input input') && input.value.trimStart().startsWith('#') ? '#' : '';
  const list = document.querySelector('#workspace-tags');
  const options = tagCounts(data).map(([tag]) => '<option value="' + html(prefix + tag) + '"></option>').join('');
  if (list.innerHTML !== options) list.innerHTML = options;
}

function syncStaticChrome() {
  const lang = getLanguage();
  const setText = (sel, key) => {
    const el = document.querySelector(sel);
    if (el) el.textContent = t(key);
  };
  const setAttr = (sel, attr, key) => {
    const el = document.querySelector(sel);
    if (el) el.setAttribute(attr, t(key));
  };
  setText('.skip-link', 'app.skipToContent');
  setText('.brand-copy small', 'app.subtitle');
  setText('.sidebar nav[aria-label] > .nav-heading', 'app.workspace');
  setText('.local-status > span:last-child', 'app.storedOnDevice');
  setAttr('.sidebar-scrim', 'aria-label', 'app.closeNav');
  setAttr('.sidebar-toggle', 'aria-label', 'app.toggleNav');
  setAttr('.sidebar-toggle', 'title', 'app.toggleNav');
  setAttr('#command-trigger', 'aria-label', 'app.openCommandPalette');
  setAttr('#command-trigger', 'title', 'app.openCommandPalette');
  setAttr('#command-palette', 'aria-label', 'commands.ariaLabel');
  setAttr('#command-search', 'aria-label', 'commands.searchAria');
  setAttr('#command-search', 'placeholder', 'commands.placeholder');
  setAttr('#command-close', 'aria-label', 'commands.closeAria');
  setAttr('#command-results', 'aria-label', 'commands.resultsAria');
  setText('#command-empty', 'commands.empty');
  setText('#focus-quotes-heading', 'focus.quotesTitle');
  setText('#focus-checkin-heading', 'focus.checkinHeading');
  setText('label[for="checkin-summary"]', 'focus.checkinQuestion');
  setAttr('#checkin-summary', 'placeholder', 'focus.checkinPlaceholder');
  setText('.focus-rating-field legend', 'focus.checkinRatingLegend');
  setAttr('#focus-checkin-ratings', 'aria-label', 'focus.checkinRatingAria');
  setText('#focus-checkin-form button[data-action="focus-checkin-skip"].button', 'common.skip');
  setText('#focus-checkin-form button[type="submit"]', 'focus.checkinSave');
  setAttr('#global-mini-timer', 'aria-label', 'focus.miniTimerAria');
  const navMap = {
    dashboard: 'nav.dashboard', today: 'nav.today', inbox: 'nav.inbox', tags: 'nav.tags',
    tasks: 'nav.tasks', roadmap: 'nav.roadmap', focus: 'nav.focus', review: 'nav.review',
    analytics: 'nav.analytics', trash: 'nav.trash', settings: 'nav.settings',
  };
  for (const [nav, key] of Object.entries(navMap)) {
    const link = document.querySelector('[data-nav="' + nav + '"]');
    if (!link) continue;
    const label = t(key);
    link.setAttribute('title', label);
    const span = link.querySelector(':scope > span:not(.inbox-count)');
    if (span) span.textContent = label;
  }
  const langToggle = document.querySelector('#language-toggle');
  if (langToggle) {
    langToggle.setAttribute('aria-label', t('app.languageSwitchLabel'));
    langToggle.setAttribute('title', t('app.languageSwitchLabel'));
    const labelEl = langToggle.querySelector('.lang-toggle-label');
    if (labelEl) labelEl.textContent = t('app.language');
    langToggle.querySelectorAll('[data-lang-pill]').forEach(pill => {
      pill.classList.toggle('is-active', pill.dataset.langPill === lang);
    });
  }
}

function renderChrome(current, crumbs = []) {
  syncSidebar();
  syncStaticChrome();
  appearance.sync();
  document.querySelectorAll('[data-nav]').forEach(link => {
    const active = link.dataset.nav === current.section || (link.dataset.nav === 'tasks' && current.section === 'task');
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  breadcrumbs.innerHTML = '<a href="#/" class="crumb-home">' + html(t('app.workspace')) + '</a>' +
    crumbs.map(([name, href]) => icon('chevron-right') + (href ?
      '<a href="' + html(href) + '">' + html(name) + '</a>' :
      '<span aria-current="page">' + html(name) + '</span>')).join('');
  if (!data) return;
  const inboxBadge = document.querySelector('#inbox-count');
  inboxBadge.textContent = data.inbox.length;
  document.querySelector('[data-nav="inbox"]').setAttribute('aria-label', t('nav.inboxAria', { count: data.inbox.length }));
  const trashBadge = document.querySelector('#trash-count');
  if (trashBadge) {
    const trashTotal = data.trash?.length ?? 0;
    trashBadge.textContent = trashTotal || '';
    trashBadge.hidden = !trashTotal;
    document.querySelector('[data-nav="trash"]')?.setAttribute('aria-label',
      trashTotal === 1 ? t('nav.trashAriaOne') : t('nav.trashAriaMany', { count: trashTotal }));
  }
  const todayBadge = document.querySelector('#today-count');
  if (todayBadge) {
    const todayTotal = todayActionCount(data);
    todayBadge.textContent = todayTotal || '';
    todayBadge.hidden = !todayTotal;
    document.querySelector('[data-nav="today"]')?.setAttribute('aria-label', t('nav.todayAria', { count: todayTotal }));
  }
  const reviewBadge = document.querySelector('#review-count');
  if (reviewBadge) {
    const dueTotal = dueReviewCount(data);
    reviewBadge.textContent = dueTotal || '';
    reviewBadge.hidden = !dueTotal;
    document.querySelector('[data-nav="review"]')?.setAttribute('aria-label', t('nav.reviewAria', { count: dueTotal }));
  }
  syncTagOptions(document.activeElement);
  const selectedSubject = current.section === 'task' ?
    data.tasks.find(item => item.id === current.id)?.subjectId : current.id;
  subjectNav.innerHTML = '<div class="nav-heading subjects-heading"><span>' + html(t('app.subjects')) + '</span>' +
    iconAction(t('common.newSubject'), 'new-subject', 'plus') + '</div>' +
    data.subjects.map(subject => '<a href="' + subjectUrl(subject.id) + '" class="nav-link subject-link" title="' +
      html(subject.name) + '" aria-label="' + html(subject.name) + '"' +
      (selectedSubject === subject.id ? ' aria-current="page"' : '') + '>' + subjectMark(subject, 'small-mark') +
      '<span class="subject-nav-name">' + html(subject.name) + '</span></a>').join('');
  topbarActions.innerHTML = current.section === 'dashboard' && data.subjects.length ?
    action(t('common.newTask'), 'new-task', { glyph: 'plus', style: 'topbar-task' }) : '';
}

function render() {
  if (!data) return;
  setLanguage(data.settings?.language || 'en');
  document.querySelector('#command-trigger').disabled = false;
  focus.useWorkspace(data.workspaceId);
  const current = route();
  const subject = data.subjects.find(item => item.id === current.id);
  const task = data.tasks.find(item => item.id === current.id);
  let crumbs;
  let content;
  let split;
  if (current.section === 'subjects') main.dataset.readingSubject = current.id || '';
  roadmap.editingSubtaskId = uiState.editingSubtaskId;
  roadmap.editingCapacity = uiState.editingCapacity;
  switch (current.section) {
    case 'today':
      uiState.todayTab = current.todayTab || 'overview';
      crumbs = uiState.todayTab === 'schedule' ? [[t('nav.today'), '#/today'], [t('nav.hourlySchedule')]] : [[t('nav.today')]];
      content = todayPage(data, uiState);
      break;
    case 'subjects':
      crumbs = [[subject?.name || t('common.subject')]];
      split = current.preview && data.resources.find(item => item.id === current.materialId && item.subjectId === current.id && item.type === 'file');
      content = subject && subjectPage(data, subject, current.tab, filters, split, uiState, roadmap);
      break;
    case 'inbox':
      crumbs = [[t('nav.inbox')]];
      content = inboxPage(data);
      break;
    case 'trash':
      crumbs = [[t('nav.trash')]];
      content = trashPage(data);
      break;
    case 'tags':
      crumbs = current.tag ? [[t('nav.tags'), '#/tags'], ['#' + current.tag]] : [[t('nav.tags')]];
      content = tagsPage(data, current.tag);
      break;
    case 'task': {
      const parent = data.subjects.find(item => item.id === task?.subjectId);
      crumbs = [[t('nav.tasks'), '#/tasks'], [task?.title || t('common.task')]];
      if (parent) crumbs.splice(1, 0, [parent.name, subjectUrl(parent.id)]);
      content = task && taskPage(data, task, uiState);
      break;
    }
    case 'tasks':
      if (roadmap.subjectId && !data.subjects.some(item => item.id === roadmap.subjectId)) roadmap.subjectId = '';
      crumbs = [[t('nav.tasks')]];
      content = allTasks(data, filters, uiState, roadmap);
      break;
    case 'roadmap':
      if (roadmap.subjectId && !data.subjects.some(item => item.id === roadmap.subjectId)) roadmap.subjectId = '';
      crumbs = [[t('nav.roadmap')]];
      content = roadmapPage(data, roadmap);
      break;
    case 'focus':
      crumbs = [[t('nav.focus')]];
      break;
    case 'review':
      crumbs = [[t('nav.review')]];
      content = reviewPage(data);
      break;
    case 'analytics':
      crumbs = [[t('nav.analytics')]];
      content = analytics.page(data);
      break;
    case 'settings':
      crumbs = [[t('nav.settings')]];
      content = settingsPage(data.settings);
      break;
    case 'dashboard':
      crumbs = [[t('nav.dashboard')]];
      content = captureBar(true) + dashboard(data);
      break;
  }
  const title = crumbs.at(-1)[0] + ' · ' + t('app.name');
  const active = document.activeElement;
  const selector = focusSelector(active);
  const previousChart = main.querySelector('#roadmap-gantt');
  const chartScroll = previousChart?.scrollLeft;
  const previousScheduleScroll = main.querySelector('.schedule-grid-scroll')?.scrollTop;
  const previousQuickAdd = main.querySelector('#roadmap-quick-add');
  const sameWorkspace = main.dataset.workspaceId === data.workspaceId;
  const captureDraft = sameWorkspace ? main.querySelector('#capture-content')?.value : undefined;
  const tagDrafts = sameWorkspace ? [...main.querySelectorAll('.tag-editor input')].filter(input => input.value) : [];
  const notesDraft = sameWorkspace && main.querySelector('#notes-form[data-dirty]');
  main.dataset.workspaceId = data.workspaceId;
  const calendarScroll = analytics.captureScroll();
  renderChrome(current, crumbs);
  if (current.section === 'focus') {
    preview.sync();
    focus.render();
  } else {
    focus.leave();
    if (!split) preview.sync();
    let page = main.querySelector(':scope > #page-content');
    if (!page) {
      main.innerHTML = '<div id="page-content"></div>';
      page = main.firstElementChild;
    }
    page.innerHTML = content || empty('book-open', t('app.missingItemTitle'), t('app.missingItemDesc'),
      '<a class="button" href="#/">' + html(t('app.goToDashboard')) + '</a>');
    if (split) {
      preview.sync(subject, split);
      const pane = main.querySelector('#subject-split');
      pane.querySelector('.backlinks')?.remove();
      pane.append(page.querySelector('.backlinks'));
    }
    if (current.section === 'settings') loadBackups(page.querySelector('#backup-list'));
  }
  if (captureDraft) {
    const capture = main.querySelector('#capture-content');
    if (capture) {
      capture.value = captureDraft;
      capture.form.dataset.dirty = 'true';
    }
  }
  for (const input of tagDrafts) {
    const replacement = document.getElementById(input.id);
    if (replacement) {
      replacement.value = input.value;
      replacement.form.dataset.dirty = 'true';
    }
  }
  analytics.restoreScroll(calendarScroll);
  focus.activate(title);
  const chart = main.querySelector('#roadmap-gantt');
  if (chart && previousChart?.dataset.scrollKey === chart.dataset.scrollKey) chart.scrollLeft = chartScroll;
  const scheduleScroll = main.querySelector('.schedule-grid-scroll');
  if (scheduleScroll) {
    if (previousScheduleScroll !== undefined) {
      scheduleScroll.scrollTop = previousScheduleScroll;
    } else {
      const activeDay = uiState.scheduleDate || dateKey();
      const firstBlockHour = data.dailyPlans?.[activeDay]?.timeBlocks?.[0]?.startHour;
      const targetHour = firstBlockHour ?? Math.max(8, Math.min(20, new Date().getHours() - 1));
      scheduleScroll.scrollTop = Math.max(0, (targetHour - 6) * 56 - 20);
    }
  }
  const quickAdd = main.querySelector('#roadmap-quick-add');
  if (quickAdd && previousQuickAdd) {
    for (const [name, value] of new FormData(previousQuickAdd)) {
      if (name !== 'subjectId' || data.subjects.some(item => item.id === value)) quickAdd.elements[name].value = value;
    }
    quickAdd.inert = previousQuickAdd.inert;
  }
  const notes = main.querySelector('#notes-form');
  if (notes && notesDraft && notes.dataset.id === notesDraft.dataset.id && notes.elements.notes.value !== notesDraft.elements.notes.value) {
    notes.elements.notes.value = notesDraft.elements.notes.value;
    notes.dataset.dirty = 'true';
  }
  studio.sync();
  syncRoadmapDrawer();
  refreshIcons();
  if (selector && !active.isConnected) (document.querySelector(selector) || main).focus({ preventScroll: true });
}

function focusSelector(active) {
  if (!active) return '';
  if (active.id) return '#' + CSS.escape(active.id);
  if (active.dataset.action) {
    const action = '[data-action="' + CSS.escape(active.dataset.action) + '"]';
    return active.dataset.id == null ? action : action + '[data-id="' + CSS.escape(active.dataset.id) + '"]';
  }
  if (active.form?.id === 'roadmap-quick-add' && active.name) return '#roadmap-quick-add [name="' + CSS.escape(active.name) + '"]';
  if (active.dataset.toggleTask) return '[data-toggle-task="' + CSS.escape(active.dataset.toggleTask) + '"]';
  if (active.dataset.toggleSubtask) return '[data-toggle-subtask="' + CSS.escape(active.dataset.toggleSubtask) + '"]';
  return '';
}

async function load() {
  try {
    data = await request('/workspace');
    render();
  } catch (error) {
    notify(error.message, true);
    renderChrome(route());
    main.innerHTML = empty('circle-alert', t('app.loadErrorTitle'), error.message,
      action(t('app.tryAgain'), 'reload', { glyph: 'refresh-cw' }));
    refreshIcons();
  }
}

function mutate(operation, message, after, replacesWorkspace = false) {
  const result = writes.then(async () => {
    const value = await operation();
    data = replacesWorkspace ? value : await request('/workspace');
    if (replacesWorkspace) workspaceChanges?.postMessage(data.workspaceId);
    after?.(value);
    render();
    if (message) notify(message);
    return value;
  });
  writes = result.catch(() => {});
  return result;
}

function save(collection, id, body, message) {
  return mutate(() => request('/' + collection + (id ? '/' + id : ''), {
    method: id ? 'PATCH' : 'POST', body,
  }), message);
}

function updateTags(form, value, remove = false) {
  const tag = normalizeTag(value);
  if (!tag || form.dataset.saving) return;
  const { collection, tagsFor: id } = form.dataset;
  const input = form.elements.tag;
  const original = input.value;
  form.dataset.saving = 'true';
  return mutate(() => request('/' + collection + '/' + id + '/tags/' + encodeURIComponent(tag),
    { method: remove ? 'DELETE' : 'PUT' }), t('toast.tagsSaved'), () => {
    const current = document.getElementById(input.id);
    if (!remove && current?.value === original) current.value = '';
  }).finally(() => { delete form.dataset.saving; });
}

function editSubject(subject) {
  openEditor({
    title: subject ? t('form.editSubject') : t('form.newSubject'), content: subjectForm(subject),
    submit: subject ? t('common.saveChanges') : t('form.createSubject'),
    deleteAction: subject && (() => deleteItem('subjects', subject)),
    onSubmit: form => save('subjects', subject?.id, Object.fromEntries(form), subject ? t('toast.subjectSaved') : t('toast.subjectCreated')),
  });
}

function editTask(task, subjectId, defaults = {}) {
  if (!data.subjects.length) return editSubject();
  openEditor({
    title: task ? t('form.editTask') : t('form.newTask'),
    content: taskForm(data.subjects, task ?? { subjectId, ...defaults }),
    submit: task ? t('common.saveChanges') : t('form.createTask'),
    deleteAction: task && (() => deleteItem('tasks', task)),
    onSubmit: form => {
      const fields = parseTaskForm(form, task);
      const rollingOver = Boolean(task && task.status !== 'Done' && fields.status === 'Done' && fields.recurrence?.enabled);
      if (rollingOver) fields.completedDate = dateKey();
      return mutate(() => request('/tasks' + (task?.id ? '/' + task.id : ''), {
        method: task?.id ? 'PATCH' : 'POST',
        body: fields,
      }), undefined, updated => {
        if (rollingOver && updated.status === 'Not Started' && updated.deadline) {
          notify(t('recurrence.rolledOver', { date: updated.deadline }), false, {
            label: t('recurrence.stopRepeating'),
            action: 'stop-recurrence-done',
            id: updated.id,
          });
        } else {
          notify(task ? t('toast.taskSaved') : t('toast.taskCreated'));
        }
      });
    },
  });
}

function editMilestone(milestone) {
  closeEditor();
  openEditor({
    title: milestone ? t('milestones.editTitle') : t('milestones.newTitle'),
    content: milestoneForm(data.subjects, milestone),
    submit: milestone ? t('common.saveChanges') : t('milestones.pinSubmit'),
    deleteAction: milestone && (() => confirmDeleteMilestone(milestone)),
    onSubmit: form => {
      const fields = Object.fromEntries(form);
      if (!fields.subjectId) fields.subjectId = null;
      return save('milestones', milestone?.id, fields, milestone ? t('toast.milestoneUpdated') : t('toast.milestonePinned'));
    },
  });
}

function confirmDeleteMilestone(milestone) {
  closeEditor();
  openEditor({
    title: t('milestones.deleteTitle'),
    danger: true,
    submit: t('milestones.deleteSubmit'),
    content: '<p class="dialog-note full-field">' + t('milestones.deleteConfirm', { title: '<strong>' + html(milestone.title) + '</strong>' }) + '</p>',
    onSubmit: () => mutate(() => request('/milestones/' + milestone.id, { method: 'DELETE' }), t('toast.milestoneDeleted')),
  });
}

function manageMilestones() {
  closeEditor();
  openEditor({
    title: t('milestones.manageTitle'),
    content: milestonesManagerMarkup(data),
    submit: t('common.done'),
    onSubmit: () => Promise.resolve(),
  });
}

function editMaterial(subjectId, taskId, resource) {
  const subject = data.subjects.find(item => item.id === subjectId);
  const tasks = data.tasks.filter(item => item.subjectId === subjectId);
  const lockedTaskId = drawer.open && drawer.dataset.taskId === taskId ? taskId : undefined;
  openEditor({
    title: resource ? t('form.editMaterial') : t('form.addMaterial'),
    content: materialForm(subject, tasks, resource ?? { taskId }, Boolean(resource), lockedTaskId),
    submit: resource ? t('common.saveChanges') : t('form.addMaterial'),
    focusAfterClose: lockedTaskId ? drawerAttachmentButton : undefined,
    onSubmit: form => save('resources', resource?.id, form.get('type') === 'file' ? form : Object.fromEntries(form),
      resource ? t('toast.materialSaved') : form.get('type') === 'file' ? t('toast.fileUploaded') : t('toast.materialAdded')),
  });
}

// Soft delete: the item moves to the Trash (its files stay on disk) and the toast offers an instant Undo.
function deleteItem(collection, item) {
  if (!item) return;
  let trashId;
  return mutate(async () => {
    trashId = await softDelete('/' + collection + '/' + item.id);
  }, undefined, () => {
    const current = route();
    if (current.id !== item.id) return;
    location.hash = collection === 'subjects' ? '#/' : subjectUrl(item.subjectId);
  }).then(() => notifyDeleted(item.name || item.title, trashId));
}

function setSettings(fields, message = t('toast.settingsSaved')) {
  return mutate(() => request('/settings', { method: 'PATCH', body: fields }), message);
}

function switchLanguage(nextLang) {
  const lang = nextLang === 'vi' ? 'vi' : 'en';
  if (!data || data.settings?.language === lang) return;
  setLanguage(lang);
  return setSettings({ language: lang }, t('app.languageSaved'));
}

async function loadBackups(list) {
  try {
    const rows = await request('/backups');
    if (!list.isConnected) return;
    list.innerHTML = backupRows(rows);
    refreshIcons();
  } catch (error) {
    list.innerHTML = '<div class="setting-row"><p>' + html(error.message) + '</p>' + action(t('app.tryAgain'), 'reload') + '</div>';
  }
}

function restoreSnapshot(filename) {
  openEditor({
    title: t('settings.restoreSnapshotTitle'), submit: t('form.restoreWorkspace'), danger: true,
    content: '<p class="dialog-note full-field">' + t('settings.restoreSnapshotBody', { filename: '<strong>' + html(filename) + '</strong>' }) + '</p>',
    onSubmit: () => mutate(() => request('/backups/' + encodeURIComponent(filename) + '/restore', { method: 'POST' }),
      t('toast.workspaceRestored'), undefined, true),
  });
}

function replaceWorkspace(action) {
  const sample = action === 'sample';
  const label = sample ? t('settings.loadSample') : t('settings.resetWorkspace');
  openEditor({
    title: label + '?', submit: label, danger: true,
    content: '<p class="dialog-note full-field">' + html(t('settings.replaceWarning')) + '</p>',
    onSubmit: () => mutate(() => request('/workspace/' + action, { method: 'POST', body: { confirm: true } }),
      sample ? t('toast.sampleLoaded') : t('toast.workspaceReset'), undefined, true),
  });
}

function focusDestination() {
  if (route().preview) {
    (document.querySelector('#split-close') || main).focus();
    return;
  }
  const id = route().materialId;
  const link = id && document.getElementById('material-' + id);
  (link || main).focus();
}

setupCommands({
  getData: () => data,
  quickCommand() {
    const current = route();
    const task = current.section === 'task' && data.tasks.find(item => item.id === current.id);
    const subject = data.subjects.find(item => item.id === (task?.subjectId || current.id)) || data.subjects[0];
    return { label: focus.sessionActive ? t('commands.returnFocus') : t('commands.startQuickFocus'),
      detail: focus.sessionActive ? t('nav.focus') : subject ? t('commands.quickFocusDetail', { subject: subject.name }) : t('commands.createSubjectDetail'),
      glyph: 'timer', href: '#/focus', quick: true, subjectId: subject?.id, taskId: task?.id };
  },
  choose(command) {
    void analytics.flush();
    if (document.querySelector('#editor[open] [type="submit"]:disabled')) return notify(t('app.waitForSave'));
    if (document.querySelector('dialog[open] form[data-dirty], main form[data-dirty]') &&
      !window.confirm(t('app.discardChangesConfirm'))) return;
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
    sidebarOpen = false;
    syncSidebar();
    if (command.quick && !focus.sessionActive) {
      if (command.subjectId) focus.quickStart(command.subjectId, command.taskId);
      else return editSubject();
    }
    if (location.hash === command.href) focusDestination();
    else location.hash = command.href;
  },
});

function filterTasks() {
  const list = document.querySelector('#task-list');
  if (!list) return;
  const current = route();
  const isSubject = current.section === 'subjects';
  const viewMode = isSubject ? (uiState.subjectTaskView || 'list') : (uiState.globalTaskView || 'list');
  if (viewMode === 'kanban') {
    list.innerHTML = kanbanBoard(data, filters, isSubject ? current.id : '');
  } else {
    list.innerHTML = taskList(data, filters, isSubject ? current.id : undefined, uiState);
  }
  refreshIcons();
}

function setRoadmapView(field, value) {
  roadmap[field] = value;
  render();
}

function toggleRoadmapAdd(adding) {
  roadmap.adding = adding;
  render();
  main.querySelector(adding ? '#roadmap-quick-add [name="title"]' : '[data-action="roadmap-add"]')?.focus();
}

function openRoadmapTask(id, opener) {
  const task = data.tasks.find(item => item.id === id);
  if (!task || drawer.open) return;
  const subject = data.subjects.find(item => item.id === task.subjectId);
  drawerReturnFocus = focusSelector(opener);
  drawerMaterialMarkup = undefined;
  drawerSubtaskMarkup = undefined;
  drawerMetaMarkup = undefined;
  drawer.dataset.taskId = id;
  drawer.innerHTML = roadmapDrawer(task, subject);
  drawer.showModal();
  syncRoadmapDrawer();
  refreshIcons();
}

function syncRoadmapDrawer() {
  if (!drawer.open) return;
  const task = data.tasks.find(item => item.id === drawer.dataset.taskId);
  if (!task) return drawer.close();
  const subject = data.subjects.find(item => item.id === task.subjectId);
  const titleEl = drawer.querySelector('#roadmap-drawer-title');
  if (titleEl && titleEl.textContent !== task.title) titleEl.textContent = task.title;
  const metaContainer = drawer.querySelector('#roadmap-drawer-meta');
  const metaMarkup = roadmapDrawerMeta(task);
  if (metaContainer && metaMarkup !== drawerMetaMarkup) {
    metaContainer.innerHTML = metaMarkup;
    drawerMetaMarkup = metaMarkup;
  }
  const subtaskContainer = drawer.querySelector('#roadmap-subtasks');
  const subtaskMarkup = subtaskManager(task, uiState, { heading: true });
  if (subtaskContainer && subtaskMarkup !== drawerSubtaskMarkup) {
    const addDraft = subtaskContainer.querySelector('.subtask-add-form input[name="title"]')?.value;
    subtaskContainer.innerHTML = subtaskMarkup;
    drawerSubtaskMarkup = subtaskMarkup;
    if (addDraft) {
      const nextInput = subtaskContainer.querySelector('.subtask-add-form input[name="title"]');
      if (nextInput) nextInput.value = addDraft;
    }
  }
  const items = data.resources.filter(item => item.taskId === task.id);
  const markup = tagEditor(task, 'tasks', '-drawer') + materialList(items, data, subject, task, { drawer: true });
  if (markup !== drawerMaterialMarkup) {
    drawer.querySelector('#roadmap-materials').innerHTML = markup;
    drawerMaterialMarkup = markup;
  }
}

function drawerAttachmentButton() {
  return drawer.querySelector('[data-action="new-task-resource"]');
}

function moveRoadmapTask(id, { offset, anchor, after }) {
  const current = route();
  const subjectId = current.section === 'subjects' ? current.id : roadmap.subjectId;
  if (roadmap.mode !== 'manual') return;
  const focus = document.activeElement;
  return mutate(() => {
    const order = roadmapTasks(data, subjectId, true).map(task => task.id);
    const from = order.indexOf(id);
    if (from === -1 || (anchor && (anchor === id || !order.includes(anchor)))) return;
    order.splice(from, 1);
    const to = anchor ? order.indexOf(anchor) + Number(after) : from + offset;
    if (to === from || to < 0 || to > order.length) return;
    order.splice(to, 0, id);
    const moved = order.slice(Math.min(from, to), Math.max(from, to) + 1);
    return request('/roadmap/order', { method: 'PATCH', body: { roadmapOrder: moved } });
  }).then(result => {
    if (!result) return;
    if (!focus.isConnected && document.activeElement === main) {
      main.querySelector('[data-action="open-roadmap-task"][data-id="' + CSS.escape(id) + '"]')?.focus();
    }
    notify(t('toast.roadmapOrderSaved'));
  });
}

function toggleTaskCompletion(taskId, completed) {
  if (!completed) {
    return save('tasks', taskId, { status: 'Not Started' }, t('toast.taskReopened'));
  }
  return mutate(() => request('/tasks/' + taskId + '/complete', {
    method: 'POST',
    body: { completedDate: dateKey() },
  }), undefined, result => {
    if (result.rolledOver) {
      notify(t('recurrence.rolledOver', { date: result.nextDate }), false, {
        label: t('recurrence.stopRepeating'),
        action: 'stop-recurrence-done',
        id: taskId,
      });
    } else {
      notify(t('toast.taskCompleted'));
    }
  });
}

function updateTodayTopThree(transform, message) {
  const today = dateKey();
  const current = [...(data.dailyPlans?.[today]?.topThreeTaskIds ?? [])];
  const next = transform(current);
  if (!next) return;
  return mutate(() => request('/daily-plans/' + today, {
    method: 'PUT',
    body: { topThreeTaskIds: next },
  }), message);
}

function startTaskFocus(taskId) {
  const task = data.tasks.find(item => item.id === taskId);
  if (!task) return;
  if (drawer.open) drawer.close();
  const selected = focus.selectTarget(task.subjectId, task.id);
  if (location.hash !== '#/focus') {
    location.hash = '#/focus';
  } else {
    focus.render();
  }
  setTimeout(() => document.querySelector('#focus-primary')?.focus(), 0);
  if (selected) {
    notify(t('toast.focusReady', { name: task.title }));
  } else {
    notify(t('toast.focusBusyTask'));
  }
}

function startSubjectFocus(subjectId, blockLabel = '') {
  const subject = data.subjects.find(item => item.id === subjectId);
  if (!subject) return;
  if (drawer.open) drawer.close();
  const selected = focus.selectTarget(subject.id, '');
  if (location.hash !== '#/focus') {
    location.hash = '#/focus';
  } else {
    focus.render();
  }
  setTimeout(() => document.querySelector('#focus-primary')?.focus(), 0);
  if (selected) {
    notify(t('toast.focusReady', { name: blockLabel || subject.name }));
  } else {
    notify(t('toast.focusBusyTarget'));
  }
}

const actions = {
  ...focus.actions,
  ...analytics.actions,
  ...inboxActions,
  ...reviewActions,
  ...schedule.actions,
  ...templates.actions,
  ...appearance.actions,
  ...covers.actions,
  ...trashActions,
  reload: load,
  sidebar: () => {
    if (mobile.matches) {
      sidebarOpen = !sidebarOpen;
      syncSidebar();
      (sidebarOpen ? document.querySelector('.sidebar .brand') : sidebarButton).focus();
    } else if (data) {
      return setSettings({ sidebarCollapsed: !data.settings.sidebarCollapsed });
    }
  },
  theme: () => data && setSettings({ theme: data.settings.theme === 'dark' ? 'light' : 'dark' }),
  'set-theme': theme => setSettings({ theme }),
  'toggle-language': () => switchLanguage(getLanguage() === 'vi' ? 'en' : 'vi'),
  'set-language': lang => switchLanguage(lang),
  'backup-now': async (_id, button) => {
    button.disabled = true;
    try {
      await mutate(() => request('/backups/now', { method: 'POST' }), t('toast.snapshotSaved'));
    } finally {
      button.disabled = false;
    }
  },
  'restore-snapshot': restoreSnapshot,
  'new-subject': (_id, button) => button ? templates.openNewSubjectDropdown(button) : editSubject(),
  'edit-subject': id => editSubject(data.subjects.find(item => item.id === id)),
  'new-task': id => editTask(null, id),
  'kanban-new-task': composite => {
    const [status, subjectId] = (composite || '').split(':');
    editTask(null, subjectId || undefined, status ? { status } : {});
  },
  'set-task-view': composite => {
    const [scope, view] = (composite || '').split(':');
    if (!['list', 'roadmap', 'kanban'].includes(view)) return;
    if (scope === 'subject') {
      uiState.subjectTaskView = view;
      render();
    } else if (scope === 'standalone-roadmap') {
      if (view === 'roadmap') return;
      uiState.globalTaskView = view;
      location.hash = '#/tasks';
    } else {
      uiState.globalTaskView = view;
      render();
    }
  },
  'new-milestone': () => editMilestone(),
  'edit-milestone': id => {
    const item = data.milestones?.find(m => m.id === id);
    if (item) editMilestone(item);
  },
  'delete-milestone': id => {
    const item = data.milestones?.find(m => m.id === id);
    if (item) confirmDeleteMilestone(item);
  },
  'manage-milestones': () => manageMilestones(),
  'start-focus': id => startTaskFocus(id),
  'complete-task': id => toggleTaskCompletion(id, true),
  'stop-recurrence': id => mutate(() => request('/tasks/' + id + '/stop-recurrence', {
    method: 'POST',
    body: { markDone: false },
  }), t('recurrence.stopped')),
  'stop-recurrence-done': id => {
    hideToast();
    return mutate(() => request('/tasks/' + id + '/stop-recurrence', {
      method: 'POST',
      body: { markDone: true },
    }), t('recurrence.stoppedDone'));
  },
  'today-pin': id => updateTodayTopThree(list => {
    if (list.includes(id) || list.length >= 3) return null;
    return [...list, id];
  }, t('toast.pinnedTop3')),
  'today-unpin': id => updateTodayTopThree(list => list.filter(item => item !== id), t('toast.unpinnedTop3')),
  'toggle-subtasks': id => {
    if (expandedSubtasks.has(id)) expandedSubtasks.delete(id);
    else expandedSubtasks.add(id);
    if (uiState.editingSubtaskId) uiState.editingSubtaskId = '';
    render();
  },
  'edit-subtask': id => {
    uiState.editingSubtaskId = id;
    drawerSubtaskMarkup = undefined;
    render();
    const container = drawer.open ? drawer : main;
    const editInput = container.querySelector('.subtask-edit-form[data-subtask-id="' + CSS.escape(id) + '"] input[name="title"]');
    editInput?.focus();
    editInput?.select();
  },
  'cancel-edit-subtask': () => {
    uiState.editingSubtaskId = '';
    drawerSubtaskMarkup = undefined;
    render();
  },
  'move-subtask-up': compositeId => {
    const [taskId, subtaskId] = compositeId.split(':');
    return mutate(() => request('/tasks/' + taskId + '/subtasks/' + subtaskId + '/move', {
      method: 'PATCH',
      body: { offset: -1 },
    }));
  },
  'move-subtask-down': compositeId => {
    const [taskId, subtaskId] = compositeId.split(':');
    return mutate(() => request('/tasks/' + taskId + '/subtasks/' + subtaskId + '/move', {
      method: 'PATCH',
      body: { offset: 1 },
    }));
  },
  'delete-subtask': compositeId => {
    const [taskId, subtaskId] = compositeId.split(':');
    return mutate(() => request('/tasks/' + taskId + '/subtasks/' + subtaskId, {
      method: 'DELETE',
    }), t('toast.subtaskDeleted'));
  },
  'radar-select-day': day => {
    if (route().section === 'today') {
      uiState.todayRadarDay = uiState.todayRadarDay === day ? '' : day;
    } else {
      roadmap.selectedDay = roadmap.selectedDay === day ? '' : day;
    }
    render();
  },
  'radar-clear-day': () => {
    uiState.todayRadarDay = '';
    roadmap.selectedDay = '';
    render();
  },
  'edit-capacity': () => {
    uiState.editingCapacity = true;
    render();
    main.querySelector('#inline-capacity-input')?.focus();
    main.querySelector('#inline-capacity-input')?.select();
  },
  'cancel-edit-capacity': () => {
    uiState.editingCapacity = false;
    render();
  },
  'roadmap-add': () => toggleRoadmapAdd(true),
  'roadmap-cancel-add': () => toggleRoadmapAdd(false),
  'roadmap-mode': value => setRoadmapView('mode', value),
  'roadmap-view': value => setRoadmapView('view', value),
  'roadmap-scale': value => setRoadmapView('scale', value),
  'open-roadmap-task': openRoadmapTask,
  'close-roadmap-task': () => drawer.close(),
  'roadmap-move-up': id => moveRoadmapTask(id, { offset: -1 }),
  'roadmap-move-down': id => moveRoadmapTask(id, { offset: 1 }),
  'edit-task': id => editTask(data.tasks.find(item => item.id === id)),
  'delete-task': id => deleteItem('tasks', data.tasks.find(item => item.id === id)),
  'new-resource': id => editMaterial(id),
  'new-task-resource': id => editMaterial(data.tasks.find(item => item.id === id).subjectId, id),
  'edit-resource': id => {
    const resource = data.resources.find(item => item.id === id);
    editMaterial(resource.subjectId, resource.taskId, resource);
  },
  'delete-resource': id => deleteItem('resources', data.resources.find(item => item.id === id)),
  'remove-tag': (tag, target) => updateTags(target.form, tag, true),
  'cycle-reading': (id, button) => {
    button.disabled = true;
    return mutate(() => {
      const item = data.resources.find(resource => resource.id === id);
      const index = readingStatuses.indexOf(item.readingStatus);
      return request('/resources/' + id, { method: 'PATCH', body: { readingStatus: readingStatuses[(index + 1) % readingStatuses.length] } });
    }, t('toast.readingStatusSaved')).finally(() => { button.disabled = false; });
  },
  'clear-filters': () => {
    Object.assign(filters, { search: '', status: '', priority: '', kanbanSubjectId: '' });
    render();
    main.querySelector('#task-search')?.focus();
  },
  export: async () => {
    await exportBackup();
    notify(t('toast.backupDownloaded'));
  },
  'export-calendar': async subjectId => {
    await exportCalendar({ subjectId });
    notify(t('common.calendarDownloaded'));
  },
  'sample-workspace': () => replaceWorkspace('sample'),
  'reset-workspace': () => replaceWorkspace('reset'),
  import: () => openEditor({
    title: t('form.restoreWorkspace'), content: importForm(), submit: t('form.restoreWorkspace'), danger: true,
    onSubmit: form => mutate(() => importBackup(form.get('backup')), t('toast.workspaceRestored'), undefined, true),
  }),
};

window.addEventListener('hashchange', () => {
  void analytics.flush();
  sidebarOpen = false;
  roadmap.adding = false;
  uiState.editingCapacity = false;
  uiState.editingSubtaskId = '';
  if (drawer.open) drawer.close();
  Object.assign(filters, { search: '', status: '', priority: '', kanbanSubjectId: '' });
  const current = route();
  const targetMaterial = current.materialId && data?.resources.find(item => item.id === current.materialId);
  if (main.dataset.readingSubject !== current.id || (targetMaterial && targetMaterial.readingStatus !== filters.readingStatus)) {
    filters.readingStatus = '';
  }
  main.dataset.readingSubject = current.section === 'subjects' ? current.id : '';
  render();
  window.scrollTo(0, 0);
  focusDestination();
});

mobile.addEventListener('change', () => {
  sidebarOpen = false;
  syncSidebar();
});

document.addEventListener('click', async event => {
  if (event.target.closest('.skip-link')) {
    event.preventDefault();
    main.focus();
    return;
  }
  if (sidebarOpen && event.target.closest('.sidebar a')) {
    sidebarOpen = false;
    syncSidebar();
    main.focus({ preventScroll: true });
  }
  const target = event.target.closest('[data-action]');
  if (!target) return;
  try {
    await actions[target.dataset.action]?.(target.dataset.id, target);
  } catch (error) {
    notify(error.message, true);
  }
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && sidebarOpen && !document.querySelector('dialog[open]')) {
    sidebarOpen = false;
    syncSidebar();
    sidebarButton.focus();
  }
});

document.addEventListener('input', event => {
  if (event.target.form) event.target.form.dataset.dirty = 'true';
  if (event.target.matches('.tag-input input')) syncTagOptions(event.target);
  focus.input(event.target);
  if (event.target.id === 'task-search') {
    filters.search = event.target.value;
    filterTasks();
  }
  if (event.target.id === 'roadmap-task-notes') drawer.querySelector('.roadmap-notes-feedback').textContent = '';
});

document.addEventListener('focusin', event => {
  if (event.target.matches('.tag-input input')) syncTagOptions(event.target);
});

document.addEventListener('change', async event => {
  const target = event.target;
  analytics.change(target);
  if (target.id.startsWith('focus-')) {
    try {
      await focus.change(target);
    } catch (error) {
      if (route().section === 'focus') focus.render();
      notify(error.message, true);
    }
  }
  if (target.id === 'roadmap-subject') setRoadmapView('subjectId', target.value);
  if (target.id === 'reading-filter') {
    filters.readingStatus = target.value;
    render();
  }
  if (target.id === 'task-status' || target.id === 'task-priority') {
    filters[target.id.replace('task-', '')] = target.value;
    filterTasks();
  }
  if (target.id === 'kanban-subject') {
    filters.kanbanSubjectId = target.value;
    filterTasks();
  }
  if (target.matches('[data-today-pin]')) {
    const taskId = target.value;
    if (!taskId) return;
    target.disabled = true;
    try {
      await updateTodayTopThree(list => (list.includes(taskId) || list.length >= 3 ? null : [...list, taskId]),
        t('toast.pinnedTop3'));
    } catch (error) {
      target.value = '';
      target.disabled = false;
      notify(error.message, true);
    }
    return;
  }
  if (target.dataset.toggleSubtask) {
    const subtaskId = target.dataset.toggleSubtask;
    const taskId = target.dataset.taskId;
    const done = target.checked;
    target.disabled = true;
    try {
      await mutate(() => request('/tasks/' + taskId + '/subtasks/' + subtaskId, {
        method: 'PATCH',
        body: { done },
      }));
    } catch (error) {
      target.checked = !done;
      target.disabled = false;
      notify(error.message, true);
    }
    return;
  }
  if (!target.dataset.toggleTask) return;
  const completed = target.checked;
  target.disabled = true;
  try {
    await toggleTaskCompletion(target.dataset.toggleTask, completed);
  } catch (error) {
    target.checked = !completed;
    target.disabled = false;
    notify(error.message, true);
  }
});

drawer.addEventListener('click', event => {
  if (event.target === drawer) drawer.close();
});

drawer.addEventListener('close', () => {
  if (route().section !== 'roadmap') return;
  const target = drawerReturnFocus && main.querySelector(drawerReturnFocus);
  (target || main).focus({ preventScroll: true });
});

function clearDropTarget() {
  dropRow?.removeAttribute('data-drop');
  dropRow = undefined;
}

function endRoadmapDrag() {
  dragRow?.classList.remove('roadmap-dragging');
  dragRow = undefined;
  clearDropTarget();
}

main.addEventListener('dragstart', event => {
  if (!event.target.closest('.roadmap-grip')) return;
  dragRow = event.target.closest('[data-roadmap-row]');
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', dragRow.dataset.roadmapRow);
  event.dataTransfer.setDragImage(dragRow, 24, 24);
  dragRow.classList.add('roadmap-dragging');
});

main.addEventListener('dragover', event => {
  if (!dragRow?.isConnected) return;
  const row = event.target.closest('[data-roadmap-row]');
  if (row !== dropRow) clearDropTarget();
  if (!row || row === dragRow) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  const { top, height } = row.getBoundingClientRect();
  row.dataset.drop = event.clientY > top + height / 2 ? 'after' : 'before';
  dropRow = row;
});

main.addEventListener('dragleave', event => {
  if (dropRow && !dropRow.contains(event.relatedTarget)) clearDropTarget();
});

main.addEventListener('drop', async event => {
  const target = event.target.closest('[data-roadmap-row]');
  if (!dragRow?.isConnected || !target || target === dragRow) return;
  event.preventDefault();
  const id = dragRow.dataset.roadmapRow;
  const anchor = target.dataset.roadmapRow;
  const { top, height } = target.getBoundingClientRect();
  const after = event.clientY > top + height / 2;
  endRoadmapDrag();
  try {
    await moveRoadmapTask(id, { anchor, after });
  } catch (error) {
    notify(error.message, true);
  }
});

main.addEventListener('dragend', endRoadmapDrag);

async function addRoadmapTask(form) {
  if (form.inert) return;
  const fields = Object.fromEntries(new FormData(form));
  const subject = data.subjects.find(item => item.id === fields.subjectId);
  form.inert = true;
  form.querySelector('.form-error').hidden = true;
  try {
    await mutate(() => request('/tasks', { method: 'POST', body: fields }), t('toast.taskAddedToRoadmap'), () => {
      roadmap.adding = false;
    });
    if (route().section === 'roadmap') main.querySelector('[data-action="roadmap-add"]')?.focus();
  } catch (error) {
    notify(error.message, true);
    const currentForm = main.querySelector('#roadmap-quick-add');
    if (!currentForm) return;
    currentForm.inert = false;
    const output = currentForm.querySelector('.form-error');
    output.textContent = error.message;
    output.hidden = false;
    currentForm.elements.title.focus();
  }
}

async function saveRoadmapNotes(form) {
  const button = form.querySelector('button[type="submit"]');
  const feedback = form.querySelector('.roadmap-notes-feedback');
  const notes = form.elements.notes.value;
  button.disabled = true;
  feedback.textContent = '';
  feedback.classList.remove('form-error');
  try {
    await save('tasks', drawer.dataset.taskId, { notes }, t('toast.notesSaved'));
    if (form.elements.notes.value === notes) delete form.dataset.dirty;
    if (form.elements.notes.value === notes) feedback.textContent = t('toast.notesSaved');
  } catch (error) {
    notify(error.message, true);
    feedback.textContent = error.message;
    feedback.classList.add('form-error');
  } finally {
    button.disabled = false;
  }
}

document.addEventListener('submit', async event => {
  if (event.target.matches('.subtask-add-form')) {
    event.preventDefault();
    const form = event.target;
    const taskId = form.dataset.taskId;
    const title = form.elements.title.value.trim();
    if (!title || form.dataset.saving) return;
    const inDrawer = drawer.contains(form);
    form.dataset.saving = 'true';
    try {
      await mutate(() => request('/tasks/' + taskId + '/subtasks', {
        method: 'POST',
        body: { title },
      }), t('toast.subtaskAdded'), () => {
        if (inDrawer) {
          const input = drawer.querySelector('.subtask-add-form input[name="title"]');
          if (input) input.value = '';
        }
      });
      const scope = inDrawer ? drawer : main;
      scope.querySelector('.subtask-add-form[data-task-id="' + CSS.escape(taskId) + '"] input[name="title"]')?.focus();
    } catch (error) {
      notify(error.message, true);
    } finally {
      delete form.dataset.saving;
    }
    return;
  }
  if (event.target.matches('.subtask-edit-form')) {
    event.preventDefault();
    const form = event.target;
    const { taskId, subtaskId } = form.dataset;
    const title = form.elements.title.value.trim();
    if (!title || form.dataset.saving) return;
    form.dataset.saving = 'true';
    try {
      await mutate(() => request('/tasks/' + taskId + '/subtasks/' + subtaskId, {
        method: 'PATCH',
        body: { title },
      }), t('toast.subtaskUpdated'), () => {
        uiState.editingSubtaskId = '';
        drawerSubtaskMarkup = undefined;
      });
    } catch (error) {
      notify(error.message, true);
    } finally {
      delete form.dataset.saving;
    }
    return;
  }
  if (event.target.matches('[data-goals-form]')) {
    event.preventDefault();
    const form = event.target;
    const dailyMinutes = Number(form.elements.dailyMinutes.value);
    const weeklyMinutes = Number(form.elements.weeklyMinutes.value);
    if (form.dataset.saving) return;
    form.dataset.saving = 'true';
    try {
      await mutate(() => request('/settings/goals', {
        method: 'PATCH',
        body: { dailyMinutes, weeklyMinutes },
      }), t('dashboard.studyGoalsUpdated'), () => {
        analytics.closeGoalsEditor();
      });
    } catch (error) {
      notify(error.message, true);
    } finally {
      delete form.dataset.saving;
    }
    return;
  }
  if (event.target.id === 'backup-retention-form') {
    event.preventDefault();
    try {
      await setSettings({ backupRetentionDays: Number(event.target.elements.days.value) });
    } catch (error) {
      notify(error.message, true);
    }
    return;
  }
  if (event.target.matches('[data-capacity-form]')) {
    event.preventDefault();
    const form = event.target;
    const dailyCapacityMinutes = Number(form.elements.dailyCapacityMinutes.value);
    if (form.dataset.saving) return;
    form.dataset.saving = 'true';
    try {
      await mutate(() => request('/settings/capacity', {
        method: 'PATCH',
        body: { dailyCapacityMinutes },
      }), t('toast.capacitySaved'), () => {
        uiState.editingCapacity = false;
      });
    } catch (error) {
      notify(error.message, true);
    } finally {
      delete form.dataset.saving;
    }
    return;
  }
  if (event.target.matches('.tag-editor')) {
    event.preventDefault();
    try {
      await updateTags(event.target, event.target.elements.tag.value);
    } catch (error) {
      notify(error.message, true);
    }
    return;
  }
  if (event.target.id === 'schedule-custom-form') {
    event.preventDefault();
    return schedule.submitCustomBlock(event.target);
  }
  if (event.target.id === 'roadmap-quick-add' || event.target.id === 'roadmap-notes') {
    event.preventDefault();
    return event.target.id === 'roadmap-quick-add' ? addRoadmapTask(event.target) : saveRoadmapNotes(event.target);
  }
  if (event.target.id !== 'notes-form') return;
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const fields = { notes: form.elements.notes.value, workspaceId: data.workspaceId };
    await preview.flush(form.dataset.id);
    await save('subjects', form.dataset.id, fields, t('toast.notesSaved'));
  } catch (error) {
    notify(error.message, true);
  } finally {
    button.disabled = false;
  }
});

refreshIcons();
load();
