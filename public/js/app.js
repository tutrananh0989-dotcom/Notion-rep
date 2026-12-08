import { exportBackup, importBackup, request } from './api.js';
import { importForm, materialForm, openEditor, subjectForm, taskForm } from './forms.js';
import { action, empty, html, icon, iconAction, refreshIcons, subjectMark, subjectUrl } from './ui.js';
import { allTasks, dashboard, placeholder, placeholders, settingsPage, subjectPage, taskList, taskPage } from './views.js';

const main = document.querySelector('main');
const subjectNav = document.querySelector('#subject-nav');
const breadcrumbs = document.querySelector('#breadcrumbs');
const topbarActions = document.querySelector('#topbar-actions');
const themeButton = document.querySelector('#theme-toggle');
const sidebarButton = document.querySelector('.sidebar-toggle');
const toast = document.querySelector('#toast');
const mobile = matchMedia('(max-width: 760px)');
const filters = { search: '', status: '', priority: '' };
let data;
let sidebarOpen = false;
let toastTimer;
let writes = Promise.resolve();

function route() {
  const [section, id, tab] = location.hash.slice(1).split('/').filter(Boolean);
  if (section === 'subjects') {
    return { section, id, tab: ['notes', 'materials'].includes(tab) ? tab : 'tasks' };
  }
  if (section === 'tasks' && id) return { section: 'task', id };
  if (section === 'tasks' || section === 'settings' || Object.hasOwn(placeholders, section)) return { section };
  return { section: 'dashboard' };
}

function syncSidebar() {
  const collapsed = Boolean(data?.settings.sidebarCollapsed);
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  document.body.classList.toggle('mobile-nav-open', mobile.matches && sidebarOpen);
  sidebarButton.setAttribute('aria-expanded', String(mobile.matches ? sidebarOpen : !collapsed));
  document.querySelector('#sidebar').inert = mobile.matches && !sidebarOpen;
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
  const current = route();
  const subject = data.subjects.find(item => item.id === current.id);
  const task = data.tasks.find(item => item.id === current.id);
  let crumbs;
  let content;
  switch (current.section) {
    case 'subjects':
      crumbs = [[subject?.name || 'Subject']];
      content = subject && subjectPage(data, subject, current.tab, filters);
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
    case 'settings':
      crumbs = [['Settings']];
      content = settingsPage(data.settings);
      break;
    case 'dashboard':
      crumbs = [['Dashboard']];
      content = dashboard(data);
      break;
    default:
      crumbs = [[placeholders[current.section].title]];
      content = placeholder(placeholders[current.section]);
  }
  document.title = crumbs.at(-1)[0] + ' · Study Desk';
  const active = document.activeElement;
  const selector = focusSelector(active);
  renderChrome(current, crumbs);
  main.innerHTML = content || empty('book-open', 'This item is missing', 'It may have been removed from the workspace.',
    '<a class="button" href="#/">Go to dashboard</a>');
  refreshIcons();
  if (selector && !active.isConnected) (document.querySelector(selector) || main).focus({ preventScroll: true });
}

function focusSelector(active) {
  if (active.id) return '#' + CSS.escape(active.id);
  if (active.dataset.action) return '[data-action="' + CSS.escape(active.dataset.action) +
    '"][data-id="' + CSS.escape(active.dataset.id || '') + '"]';
  if (active.dataset.toggleTask) return '[data-toggle-task="' + CSS.escape(active.dataset.toggleTask) + '"]';
  return '';
}

function notify(message, failed = false) {
  toast.innerHTML = icon(failed ? 'circle-alert' : 'circle-check') + '<span>' + html(message) + '</span>';
  toast.classList.toggle('toast-error', failed);
  toast.hidden = false;
  refreshIcons();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, failed ? 6500 : 3200);
}

async function load() {
  try {
    data = await request('/workspace');
    render();
  } catch (error) {
    renderChrome(route());
    main.innerHTML = empty('circle-alert', 'Could not load Study Desk', error.message,
      action('Try again', 'reload', { glyph: 'refresh-cw' }));
    refreshIcons();
  }
}

function mutate(operation, message, after) {
  const result = writes.then(async () => {
    const value = await operation();
    data = await request('/workspace');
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
  openEditor({
    title: resource ? 'Edit material' : 'Add material',
    content: materialForm(subject, tasks, resource ?? { taskId }, Boolean(resource)),
    submit: resource ? 'Save changes' : 'Add material',
    onSubmit: form => save('resources', resource?.id, form.get('type') === 'file' ? form : Object.fromEntries(form),
      resource ? 'Material saved.' : 'Material added.'),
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
  return mutate(() => request('/settings', { method: 'PATCH', body: fields }));
}

function filterTasks() {
  const list = document.querySelector('#task-list');
  if (!list) return;
  const current = route();
  list.innerHTML = taskList(data, filters, current.section === 'subjects' ? current.id : undefined);
  refreshIcons();
}

const actions = {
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
  'edit-task': id => editTask(data.tasks.find(item => item.id === id)),
  'delete-task': id => confirmDelete('tasks', data.tasks.find(item => item.id === id)),
  'new-resource': id => editMaterial(id),
  'new-task-resource': id => editMaterial(data.tasks.find(item => item.id === id).subjectId, id),
  'edit-resource': id => {
    const resource = data.resources.find(item => item.id === id);
    editMaterial(resource.subjectId, resource.taskId, resource);
  },
  'delete-resource': id => confirmDelete('resources', data.resources.find(item => item.id === id)),
  'clear-filters': () => {
    Object.assign(filters, { search: '', status: '', priority: '' });
    render();
    main.querySelector('#task-search')?.focus();
  },
  export: async () => {
    await exportBackup();
    notify('Backup downloaded.');
  },
  import: () => openEditor({
    title: 'Restore workspace', content: importForm(), submit: 'Restore workspace', danger: true,
    onSubmit: form => mutate(() => importBackup(form.get('backup')), 'Workspace restored.'),
  }),
};

window.addEventListener('hashchange', () => {
  sidebarOpen = false;
  Object.assign(filters, { search: '', status: '', priority: '' });
  render();
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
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
    await actions[target.dataset.action]?.(target.dataset.id);
  } catch (error) {
    notify(error.message, true);
  }
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && sidebarOpen) {
    sidebarOpen = false;
    syncSidebar();
    sidebarButton.focus();
  }
});

document.addEventListener('input', event => {
  if (event.target.id === 'task-search') {
    filters.search = event.target.value;
    filterTasks();
  }
});

document.addEventListener('change', async event => {
  const target = event.target;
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

document.addEventListener('submit', async event => {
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
