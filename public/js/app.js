import { exportBackup, importBackup, request } from './api.js';
import { createAnalytics } from './analytics.js';
import { setupCommands } from './commands.js';
import { createFocusStudio } from './focus.js';
import { importForm, materialForm, openEditor, subjectForm, taskForm } from './forms.js';
import { captureBar, createInbox, inboxPage } from './inbox.js';
import { normalizeTag, readingStatuses } from './knowledge.js';
import { tagCounts, tagEditor } from './knowledge-ui.js';
import { createPreview } from './preview.js';
import { roadmapDrawer, roadmapPage, roadmapTasks } from './roadmap.js';
import { action, empty, html, icon, iconAction, notify, refreshIcons, subjectMark, subjectUrl } from './ui.js';
import { allTasks, dashboard, materialList, settingsPage, subjectPage, tagsPage, taskList, taskPage } from './views.js';

const main = document.querySelector('main');
const subjectNav = document.querySelector('#subject-nav');
const breadcrumbs = document.querySelector('#breadcrumbs');
const topbarActions = document.querySelector('#topbar-actions');
const themeButton = document.querySelector('#theme-toggle');
const sidebarButton = document.querySelector('.sidebar-toggle');
const drawer = document.querySelector('#roadmap-drawer');
const mobile = matchMedia('(max-width: 900px)');
const filters = { search: '', status: '', priority: '', readingStatus: '' };
const roadmap = { subjectId: '', mode: 'auto', view: 'timeline', scale: 'week', adding: false };
let data;
let sidebarOpen = false;
let writes = Promise.resolve();
let drawerReturnFocus;
let drawerMaterialMarkup;
let dragRow;
let dropRow;
const focus = createFocusStudio({ main, getData: () => data, mutate, notify });
const analytics = createAnalytics({ main, getData: () => data, mutate, render, notify });
const preview = createPreview({ main, getData: () => data, mutate });
const inboxActions = createInbox({ getData: () => data, mutate, openSubjectForm: editSubject, flushNotes: preview.flush });
const workspaceChanges = typeof BroadcastChannel === 'function' ? new BroadcastChannel('study-desk.workspace') : null;
workspaceChanges?.addEventListener('message', () => load());

function route() {
  const [section, id, tab, materialId, mode] = location.hash.slice(1).split('/').filter(Boolean);
  if (section === 'subjects') {
    return { section, id, tab: ['notes', 'materials'].includes(tab) ? tab : 'tasks', materialId, preview: mode === 'preview' };
  }
  if (section === 'tags') {
    try { return { section, tag: id ? decodeURIComponent(id) : '' }; }
    catch { return { section, tag: '' }; }
  }
  if (section === 'tasks' && id) return { section: 'task', id };
  if (['tasks', 'roadmap', 'focus', 'analytics', 'settings', 'inbox'].includes(section)) return { section };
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

function renderChrome(current, crumbs = []) {
  syncSidebar();
  const dark = data?.settings.theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  themeButton.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  themeButton.setAttribute('title', dark ? 'Switch to light mode' : 'Switch to dark mode');
  themeButton.setAttribute('aria-pressed', String(dark));
  themeButton.innerHTML = icon(dark ? 'sun' : 'moon') + '<span>' + (dark ? 'Light mode' : 'Dark mode') + '</span>';
  document.querySelectorAll('[data-nav]').forEach(link => {
    const active = link.dataset.nav === current.section || (link.dataset.nav === 'tasks' && current.section === 'task');
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  breadcrumbs.innerHTML = '<a href="#/" class="crumb-home">Workspace</a>' +
    crumbs.map(([name, href]) => icon('chevron-right') + (href ?
      '<a href="' + html(href) + '">' + html(name) + '</a>' :
      '<span aria-current="page">' + html(name) + '</span>')).join('');
  if (!data) return;
  const inboxBadge = document.querySelector('#inbox-count');
  inboxBadge.textContent = data.inbox.length;
  document.querySelector('[data-nav="inbox"]').setAttribute('aria-label', 'Inbox, ' + data.inbox.length + ' items');
  syncTagOptions(document.activeElement);
  const selectedSubject = current.section === 'task' ?
    data.tasks.find(item => item.id === current.id)?.subjectId : current.id;
  subjectNav.innerHTML = '<div class="nav-heading subjects-heading"><span>Subjects</span>' +
    iconAction('New subject', 'new-subject', 'plus') + '</div>' +
    data.subjects.map(subject => '<a href="' + subjectUrl(subject.id) + '" class="nav-link subject-link" title="' +
      html(subject.name) + '" aria-label="' + html(subject.name) + '"' +
      (selectedSubject === subject.id ? ' aria-current="page"' : '') + '>' + subjectMark(subject, 'small-mark') +
      '<span class="subject-nav-name">' + html(subject.name) + '</span></a>').join('');
  topbarActions.innerHTML = current.section === 'dashboard' && data.subjects.length ?
    action('New task', 'new-task', { glyph: 'plus', style: 'topbar-task' }) : '';
}

function render() {
  if (!data) return;
  document.querySelector('#command-trigger').disabled = false;
  focus.useWorkspace(data.workspaceId);
  const current = route();
  const subject = data.subjects.find(item => item.id === current.id);
  const task = data.tasks.find(item => item.id === current.id);
  let crumbs;
  let content;
  let split;
  if (current.section === 'subjects') main.dataset.readingSubject = current.id || '';
  switch (current.section) {
    case 'subjects':
      crumbs = [[subject?.name || 'Subject']];
      split = current.preview && data.resources.find(item => item.id === current.materialId && item.subjectId === current.id && item.type === 'file');
      content = subject && subjectPage(data, subject, current.tab, filters, split);
      break;
    case 'inbox':
      crumbs = [['Inbox']];
      content = inboxPage(data);
      break;
    case 'tags':
      crumbs = current.tag ? [['Tags', '#/tags'], ['#' + current.tag]] : [['Tags']];
      content = tagsPage(data, current.tag);
      break;
    case 'task': {
      const parent = data.subjects.find(item => item.id === task?.subjectId);
      crumbs = [['All Tasks', '#/tasks'], [task?.title || 'Task']];
      if (parent) crumbs.splice(1, 0, [parent.name, subjectUrl(parent.id)]);
      content = task && taskPage(data, task);
      break;
    }
    case 'tasks':
      crumbs = [['All Tasks']];
      content = allTasks(data, filters);
      break;
    case 'roadmap':
      if (roadmap.subjectId && !data.subjects.some(item => item.id === roadmap.subjectId)) roadmap.subjectId = '';
      crumbs = [['Roadmap']];
      content = roadmapPage(data, roadmap);
      break;
    case 'focus':
      crumbs = [['Focus Studio']];
      break;
    case 'analytics':
      crumbs = [['Analytics & Heatmap']];
      content = analytics.page(data);
      break;
    case 'settings':
      crumbs = [['Settings']];
      content = settingsPage(data.settings);
      break;
    case 'dashboard':
      crumbs = [['Dashboard']];
      content = captureBar(true) + dashboard(data);
      break;
  }
  const title = crumbs.at(-1)[0] + ' · Study Desk';
  const active = document.activeElement;
  const selector = focusSelector(active);
  const previousChart = main.querySelector('#roadmap-gantt');
  const chartScroll = previousChart?.scrollLeft;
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
    page.innerHTML = content || empty('book-open', 'This item is missing', 'It may have been removed from the workspace.',
      '<a class="button" href="#/">Go to dashboard</a>');
    if (split) preview.sync(subject, split);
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
  return '';
}

async function load() {
  try {
    data = await request('/workspace');
    render();
  } catch (error) {
    notify(error.message, true);
    renderChrome(route());
    main.innerHTML = empty('circle-alert', 'Could not load Study Desk', error.message,
      action('Try again', 'reload', { glyph: 'refresh-cw' }));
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
    { method: remove ? 'DELETE' : 'PUT' }), 'Tags saved.', () => {
    const current = document.getElementById(input.id);
    if (!remove && current?.value === original) current.value = '';
  }).finally(() => { delete form.dataset.saving; });
}

function editSubject(subject) {
  openEditor({
    title: subject ? 'Edit subject' : 'New subject', content: subjectForm(subject),
    submit: subject ? 'Save changes' : 'Create subject',
    deleteAction: subject && (() => confirmDelete('subjects', subject)),
    onSubmit: form => save('subjects', subject?.id, Object.fromEntries(form), subject ? 'Subject saved.' : 'Subject created.'),
  });
}

function editTask(task, subjectId) {
  if (!data.subjects.length) return editSubject();
  openEditor({
    title: task ? 'Edit task' : 'New task', content: taskForm(data.subjects, task ?? { subjectId }),
    submit: task ? 'Save changes' : 'Create task',
    deleteAction: task && (() => confirmDelete('tasks', task)),
    onSubmit: form => {
      const fields = Object.fromEntries(form);
      fields.estimatedMinutes = fields.estimatedMinutes === '' ? null : Number(fields.estimatedMinutes);
      return save('tasks', task?.id, fields, task ? 'Task saved.' : 'Task created.');
    },
  });
}

function editMaterial(subjectId, taskId, resource) {
  const subject = data.subjects.find(item => item.id === subjectId);
  const tasks = data.tasks.filter(item => item.subjectId === subjectId);
  const lockedTaskId = drawer.open && drawer.dataset.taskId === taskId ? taskId : undefined;
  openEditor({
    title: resource ? 'Edit material' : 'Add material',
    content: materialForm(subject, tasks, resource ?? { taskId }, Boolean(resource), lockedTaskId),
    submit: resource ? 'Save changes' : 'Add material',
    focusAfterClose: lockedTaskId ? drawerAttachmentButton : undefined,
    onSubmit: form => save('resources', resource?.id, form.get('type') === 'file' ? form : Object.fromEntries(form),
      resource ? 'Material saved.' : form.get('type') === 'file' ? 'File uploaded.' : 'Material added.'),
  });
}

function confirmDelete(collection, item) {
  const label = { subjects: 'subject', tasks: 'task', resources: 'material' }[collection];
  const effects = {
    subjects: ' Its tasks, notes, and materials will also be deleted.',
    tasks: ' Its attachments will also be deleted.',
    resources: item.type === 'file' ? ' The local file will be removed from the workspace.' : '',
  };
  openEditor({
    title: 'Delete ' + label + '?', danger: true, submit: 'Delete ' + label,
    focusAfterClose: drawer.open ? drawerAttachmentButton : undefined,
    content: '<p class="dialog-note full-field">Delete <strong>' + html(item.name || item.title) + '</strong>?' +
      effects[collection] + '</p>',
    onSubmit: () => mutate(() => request('/' + collection + '/' + item.id, { method: 'DELETE' }),
      'Deleted ' + label + '.', () => {
        const current = route();
        if (current.id !== item.id) return;
        location.hash = collection === 'subjects' ? '#/' : subjectUrl(item.subjectId);
      }),
  });
}

function setSettings(fields) {
  return mutate(() => request('/settings', { method: 'PATCH', body: fields }), 'Settings saved.');
}

function replaceWorkspace(action) {
  const sample = action === 'sample';
  const label = sample ? 'Load sample workspace' : 'Reset workspace';
  openEditor({
    title: label + '?', submit: label, danger: true,
    content: '<p class="dialog-note full-field">This replaces your Inbox, subjects, tasks, materials, uploaded files, study history, and settings. It also clears the current timer. Export a backup first to keep a copy.</p>',
    onSubmit: () => mutate(() => request('/workspace/' + action, { method: 'POST', body: { confirm: true } }),
      sample ? 'Sample workspace loaded.' : 'Workspace reset.', undefined, true),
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
    return { label: focus.sessionActive ? 'Return to current Focus session' : 'Start a quick Focus session',
      detail: focus.sessionActive ? 'Focus Studio' : subject ? '25 min · ' + subject.name : 'Create a subject to get started',
      glyph: 'timer', href: '#/focus', quick: true, subjectId: subject?.id, taskId: task?.id };
  },
  choose(command) {
    if (document.querySelector('#editor[open] [type="submit"]:disabled')) return notify('Wait for the current save to finish.');
    if (document.querySelector('dialog[open] form[data-dirty], main form[data-dirty]') &&
      !window.confirm('Leave this form and discard unsaved changes?')) return;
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
  list.innerHTML = taskList(data, filters, current.section === 'subjects' ? current.id : undefined);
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
  const items = data.resources.filter(item => item.taskId === task.id);
  const markup = tagEditor(task, 'tasks', '-drawer') + materialList(items, data, subject, task, { drawer: true });
  if (markup === drawerMaterialMarkup) return;
  drawer.querySelector('#roadmap-materials').innerHTML = markup;
  drawerMaterialMarkup = markup;
}

function drawerAttachmentButton() {
  return drawer.querySelector('[data-action="new-task-resource"]');
}

function moveRoadmapTask(id, { offset, anchor, after }) {
  const { subjectId } = roadmap;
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
    notify('Roadmap order saved.');
  });
}

const actions = {
  ...focus.actions,
  ...analytics.actions,
  ...inboxActions,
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
  'new-subject': () => editSubject(),
  'edit-subject': id => editSubject(data.subjects.find(item => item.id === id)),
  'new-task': id => editTask(null, id),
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
  'delete-task': id => confirmDelete('tasks', data.tasks.find(item => item.id === id)),
  'new-resource': id => editMaterial(id),
  'new-task-resource': id => editMaterial(data.tasks.find(item => item.id === id).subjectId, id),
  'edit-resource': id => {
    const resource = data.resources.find(item => item.id === id);
    editMaterial(resource.subjectId, resource.taskId, resource);
  },
  'delete-resource': id => confirmDelete('resources', data.resources.find(item => item.id === id)),
  'remove-tag': (tag, target) => updateTags(target.form, tag, true),
  'cycle-reading': (id, button) => {
    button.disabled = true;
    return mutate(() => {
      const item = data.resources.find(resource => resource.id === id);
      const index = readingStatuses.indexOf(item.readingStatus);
      return request('/resources/' + id, { method: 'PATCH', body: { readingStatus: readingStatuses[(index + 1) % readingStatuses.length] } });
    }, 'Reading status saved.').finally(() => { button.disabled = false; });
  },
  'clear-filters': () => {
    Object.assign(filters, { search: '', status: '', priority: '' });
    render();
    main.querySelector('#task-search')?.focus();
  },
  export: async () => {
    await exportBackup();
    notify('Backup downloaded.');
  },
  'sample-workspace': () => replaceWorkspace('sample'),
  'reset-workspace': () => replaceWorkspace('reset'),
  import: () => openEditor({
    title: 'Restore workspace', content: importForm(), submit: 'Restore workspace', danger: true,
    onSubmit: form => mutate(() => importBackup(form.get('backup')), 'Workspace restored.', undefined, true),
  }),
};

window.addEventListener('hashchange', () => {
  sidebarOpen = false;
  roadmap.adding = false;
  if (drawer.open) drawer.close();
  Object.assign(filters, { search: '', status: '', priority: '' });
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
  if (!target.dataset.toggleTask) return;
  const completed = target.checked;
  target.disabled = true;
  try {
    await save('tasks', target.dataset.toggleTask, { status: completed ? 'Done' : 'Not Started' },
      completed ? 'Task completed.' : 'Task reopened.');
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
    await mutate(() => request('/tasks', { method: 'POST', body: fields }), 'Task added to ' + subject.name + '.', () => {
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
    await save('tasks', drawer.dataset.taskId, { notes }, 'Notes saved.');
    if (form.elements.notes.value === notes) delete form.dataset.dirty;
    if (form.elements.notes.value === notes) feedback.textContent = 'Notes saved.';
  } catch (error) {
    notify(error.message, true);
    feedback.textContent = error.message;
    feedback.classList.add('form-error');
  } finally {
    button.disabled = false;
  }
}

document.addEventListener('submit', async event => {
  if (event.target.matches('.tag-editor')) {
    event.preventDefault();
    try {
      await updateTags(event.target, event.target.elements.tag.value);
    } catch (error) {
      notify(error.message, true);
    }
    return;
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
    await save('subjects', form.dataset.id, { notes: form.elements.notes.value }, 'Notes saved.');
  } catch (error) {
    notify(error.message, true);
  } finally {
    button.disabled = false;
  }
});

refreshIcons();
load();
