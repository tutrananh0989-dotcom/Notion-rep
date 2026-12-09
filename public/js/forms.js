import { colors, html, icon, notify, option, priorities, refreshIcons, statuses, subjectIcons } from './ui.js';
import { studyDate } from './study.js';
import { dayOfWeek, isRecurring, shortWeekdays } from './planner.js';

const dialog = document.querySelector('#editor');
let submitHandler;
let returnFocus;
let fallbackFocus;
let submitting = false;

function field(name, label, control, style = '') {
  return '<div class="field ' + style + '"><label for="editor-' + name + '">' + label + '</label>' + control + '</div>';
}

function input(name, value, attributes = '') {
  return '<input id="editor-' + name + '" name="' + name + '" value="' + html(value) + '" ' + attributes + '>';
}

function textarea(name, value, attributes = '') {
  return '<textarea id="editor-' + name + '" name="' + name + '" ' + attributes + '>' + html(value) + '</textarea>';
}

function select(name, items, current) {
  return '<select id="editor-' + name + '" name="' + name + '">' + items.map(item => option(item, item, current)).join('') + '</select>';
}

export function subjectForm(subject = {}) {
  const palette = Object.entries(colors).map(([color, label]) =>
    '<label class="color-choice"><input type="radio" name="color" value="' + color + '"' +
    ((subject.color || 'sage') === color ? ' checked' : '') + ' aria-label="' + label +
    '"><span class="color-swatch tone-' + color + '" title="' + label + '"></span></label>').join('');
  return field('name', 'Name', input('name', subject.name, 'maxlength="100" required autofocus placeholder="e.g. Environmental Science"')) +
    field('icon', 'Icon or emoji', input('icon', subject.icon ?? 'book-open', 'list="subject-icons" maxlength="32"')) +
    '<datalist id="subject-icons">' + Object.entries(subjectIcons).map(([code, label]) => option(code, label)).join('') + '</datalist>' +
    '<fieldset class="color-field"><legend>Color tag</legend><div class="color-options">' + palette + '</div></fieldset>' +
    field('description', 'Description', textarea('description', subject.description, 'maxlength="400" rows="2" placeholder="What are you studying?"'), 'full-field') +
    field('notes', 'Notes', textarea('notes', subject.notes, 'data-subject-editor maxlength="100000" rows="3" placeholder="Plain text or Markdown"'), 'full-field');
}

export function taskForm(subjects, task = {}) {
  const subjectOptions = subjects.map(item => option(item.id, item.name, task.subjectId)).join('');
  const repeating = isRecurring(task);
  const frequency = task.recurrence?.frequency || 'daily';
  const defaultDay = dayOfWeek(task.deadline || task.startDate || studyDate());
  const selectedDays = task.recurrence?.daysOfWeek?.length ? task.recurrence.daysOfWeek : [defaultDay];
  const frequencyOptions = [
    ['daily', 'Daily'],
    ['weekdays', 'Weekdays (Mon–Fri)'],
    ['weekly', 'Weekly'],
  ].map(([value, label]) => option(value, label, frequency)).join('');
  const dayPills = shortWeekdays.map((label, index) =>
    '<label class="weekday-pill"><input type="checkbox" name="repeatDays" value="' + index + '"' +
    (selectedDays.includes(index) ? ' checked' : '') + '><span>' + label + '</span></label>').join('');
  const lastCompleted = task.recurrence?.lastCompletedDate
    ? '<small class="repeat-last-done">Last completed: ' + html(task.recurrence.lastCompletedDate) + '</small>'
    : '';
  return field('title', 'Title', input('title', task.title, 'maxlength="160" required autofocus placeholder="e.g. Review chapter 2"'), 'full-field') +
    field('subjectId', 'Subject', '<select id="editor-subjectId" name="subjectId" required>' + subjectOptions + '</select>', 'full-field') +
    field('status', 'Status', select('status', statuses, task.status || 'Not Started')) +
    field('priority', 'Priority', select('priority', priorities, task.priority || 'Medium')) +
    field('startDate', 'Start date', input('startDate', task.startDate, 'type="date"')) +
    field('deadline', 'Deadline', input('deadline', task.deadline, 'type="date"')) +
    field('estimatedMinutes', 'Estimated minutes', input('estimatedMinutes', task.estimatedMinutes, 'type="number" min="0" max="9007199254740991" step="1" placeholder="e.g. 45"'), 'full-field') +
    '<div class="repeat-box full-field"><label class="repeat-toggle"><input type="checkbox" id="editor-repeatEnabled" name="repeatEnabled" value="1" data-repeat-toggle' +
    (repeating ? ' checked' : '') + '>' + icon('repeat') + '<span>Repeat task</span></label>' +
    '<div class="repeat-fields" data-repeat-fields' + (repeating ? '' : ' hidden') + '>' +
    '<div class="field"><label for="editor-repeatFrequency">Frequency</label><select id="editor-repeatFrequency" name="repeatFrequency" data-repeat-frequency>' +
    frequencyOptions + '</select></div>' +
    '<fieldset class="repeat-weekdays" data-repeat-weekly' + (frequency === 'weekly' ? '' : ' hidden') +
    '><legend>Days of the week</legend><div class="weekday-pills">' + dayPills + '</div></fieldset>' +
    lastCompleted + '</div></div>' +
    field('notes', 'Notes', textarea('notes', task.notes, 'maxlength="100000" rows="3" placeholder="Add details or a checklist"'), 'full-field');
}

export function parseTaskForm(form, existingTask) {
  const repeatEnabled = Boolean(form.get('repeatEnabled'));
  const repeatFrequency = form.get('repeatFrequency') || 'daily';
  const repeatDays = form.getAll('repeatDays').map(Number);
  const fields = Object.fromEntries(form);
  delete fields.repeatEnabled;
  delete fields.repeatFrequency;
  delete fields.repeatDays;
  fields.estimatedMinutes = fields.estimatedMinutes === '' ? null : Number(fields.estimatedMinutes);
  if (repeatEnabled) {
    const rec = { enabled: true, frequency: repeatFrequency };
    if (repeatFrequency === 'weekly') rec.daysOfWeek = repeatDays;
    if (existingTask?.recurrence?.lastCompletedDate) {
      rec.lastCompletedDate = existingTask.recurrence.lastCompletedDate;
    }
    fields.recurrence = rec;
  } else {
    fields.recurrence = null;
  }
  return fields;
}

export function quickTaskForm(subjects, subjectId) {
  return '<form id="roadmap-quick-add" class="roadmap-quick-add">' +
    '<label class="field"><span>Task title</span><input name="title" maxlength="160" required placeholder="e.g. Review chapter 2"></label>' +
    '<label class="field"><span>Subject</span><select name="subjectId" required>' +
    subjects.map(subject => option(subject.id, subject.name, subjectId)).join('') + '</select></label>' +
    '<label class="field"><span>Start date</span><input name="startDate" type="date"></label>' +
    '<label class="field"><span>Deadline</span><input name="deadline" type="date"></label>' +
    '<label class="field"><span>Priority</span><select name="priority">' +
    priorities.map(priority => option(priority, priority, 'Medium')).join('') + '</select></label>' +
    '<p class="form-error full-field" role="alert" hidden></p><div class="roadmap-form-actions full-field">' +
    '<button type="button" class="button" data-action="roadmap-cancel-add">Cancel</button>' +
    '<button type="submit" class="button primary">Add task</button></div></form>';
}

export function materialForm(subject, tasks, resource = {}, editing = false, lockedTaskId) {
  const typeControl = editing ? '' : field('type', 'Material type',
    '<select id="editor-type" name="type" data-material-type>' + option('link', 'Web link', 'link') +
    option('file', 'Local file') + '</select>', 'full-field');
  const attachmentControls = '<input type="hidden" name="subjectId" value="' + html(subject.id) + '">' +
    (lockedTaskId ? '<input type="hidden" name="taskId" value="' + html(lockedTaskId) + '">' :
      field('taskId', 'Attach to', '<select id="editor-taskId" name="taskId">' +
        option('', 'Subject only', resource.taskId ?? '') +
        tasks.map(task => option(task.id, task.title, resource.taskId)).join('') + '</select>', 'full-field'));
  const url = field('url', 'Web URL',
    input('url', resource.url, 'type="url" maxlength="2048" required placeholder="https://example.com"'), 'full-field');
  return typeControl +
    field('title', 'Title', input('title', resource.title, 'maxlength="255" required placeholder="e.g. Lecture slides"'), 'full-field') +
    (editing ? (resource.type === 'link' ? url : '') :
      '<div data-link-fields class="full-field">' + url + '</div><div data-file-fields class="full-field" hidden>' +
      field('file', 'Upload a file', '<input id="editor-file" type="file" name="file" disabled><small>Up to 25 MB per file.</small>') + '</div>') +
    field('category', 'Category', input('category', resource.category, 'maxlength="60" placeholder="e.g. Lecture, reading, reference"'), 'full-field') +
    attachmentControls;
}

export function importForm() {
  return '<p class="dialog-note full-field">Restoring a backup replaces the current workspace, including study history and Focus Studio settings.</p>' +
    field('backup', 'Backup file', '<input id="editor-backup" type="file" name="backup" accept=".json,application/json" required autofocus>', 'full-field');
}

export function videoForm(video = {}) {
  return field('title', 'Title', input('title', video.title, 'maxlength="160" required autofocus placeholder="e.g. Rainy study room"'), 'full-field') +
    field('url', 'YouTube URL', input('url', video.url, 'type="url" maxlength="2048" required placeholder="https://www.youtube.com/watch?v=…"'), 'full-field');
}

export function quoteForm(quote = {}) {
  return field('quote', 'Quote', '<textarea id="editor-quote" name="text" rows="4" maxlength="400" required autofocus>' +
    html(quote.text) + '</textarea>', 'full-field') +
    field('author', 'Author (optional)', input('author', quote.author, 'maxlength="100"'), 'full-field');
}

export function studySubjects(subjects, current) {
  return option('', 'Choose a subject', current) + subjects.map(subject => option(subject.id, subject.name, current)).join('');
}

export function studyTasks(tasks, subjectId, current) {
  return option('', 'No task', current) + tasks
    .filter(task => task.subjectId === subjectId)
    .map(task => option(task.id, task.title, current)).join('');
}

export function manualSessionForm(data, date = studyDate()) {
  return field('study-date', 'Study date', '<input id="editor-study-date" name="date" type="date" value="' +
    html(date) + '" max="' + studyDate() + '" required autofocus>') +
    field('study-minutes', 'Minutes studied', '<input id="editor-study-minutes" name="durationMinutes" type="number" min="1" max="1440" step="1" required>') +
    field('study-subject', 'Subject', '<select id="editor-study-subject" name="subjectId" required>' +
    studySubjects(data.subjects, '') + '</select>', 'full-field') +
    field('study-task', 'Task (optional)', '<select id="editor-study-task" name="taskId" disabled>' +
    studyTasks(data.tasks, '', '') + '</select>', 'full-field');
}

export function reviewItemForm(subjects, defaultSubjectId = '') {
  const subjectOptions = subjects.map(item => option(item.id, item.name, defaultSubjectId)).join('');
  return field('review-title', 'Topic to review', input('title', '', 'maxlength="200" required autofocus placeholder="e.g. Red-black tree insertion invariants"'), 'full-field') +
    field('review-subject', 'Subject', '<select id="editor-review-subject" name="subjectId" required>' + subjectOptions + '</select>', 'full-field') +
    field('review-date', 'First review date', input('nextReviewDate', studyDate(), 'type="date" required'), 'full-field');
}

export function studyGoalsForm(goals = { dailyMinutes: 120, weeklyMinutes: 720 }) {
  return field('goal-daily', 'Daily study goal (minutes)', input('dailyMinutes', goals.dailyMinutes ?? 120, 'type="number" min="1" max="1440" step="5" required autofocus'), 'full-field') +
    field('goal-weekly', 'Weekly study goal (minutes)', input('weeklyMinutes', goals.weeklyMinutes ?? 720, 'type="number" min="1" max="10080" step="15" required'), 'full-field');
}

export function openEditor({ title, content, submit = 'Save changes', danger = false, deleteAction, onSubmit, focusAfterClose }) {
  if (dialog.open) return;
  returnFocus = document.activeElement;
  fallbackFocus = focusAfterClose;
  submitHandler = onSubmit;
  dialog.innerHTML = '<form class="editor-form"><header class="dialog-header"><h2 id="dialog-heading">' + html(title) +
    '</h2><button type="button" class="icon-button" data-close-editor aria-label="Close dialog" title="Close dialog">' +
    icon('x') + '</button></header><div class="dialog-body">' + content +
    '<p class="form-error full-field" role="alert" hidden></p></div><footer class="dialog-footer">' +
    (deleteAction ? '<button type="button" class="button danger-text dialog-delete" data-delete-editor>' + icon('trash-2') +
      ' Delete</button>' : '') + '<button type="button" class="button" data-close-editor' +
    (danger ? ' autofocus' : '') + '>Cancel</button><button class="button ' +
    (danger ? 'danger' : 'primary') + '" type="submit">' + html(submit) + '</button></footer></form>';
  dialog.querySelector('[data-delete-editor]')?.addEventListener('click', () => {
    closeEditor();
    deleteAction();
  });
  refreshIcons();
  dialog.showModal();
}

export function closeEditor() {
  if (!dialog.open) return;
  dialog.close();
  (returnFocus?.isConnected ? returnFocus : fallbackFocus?.())?.focus();
}

dialog.addEventListener('click', event => {
  if (event.target.closest('[data-close-editor]') && !submitting) closeEditor();
});

dialog.addEventListener('cancel', event => {
  if (submitting) event.preventDefault();
});

dialog.addEventListener('change', event => {
  if (event.target.matches('[data-milestone-subject]')) {
    const selectedOpt = event.target.selectedOptions?.[0];
    const color = selectedOpt?.dataset.color;
    if (color) {
      const radio = dialog.querySelector('input[name="color"][value="' + CSS.escape(color) + '"]');
      if (radio) radio.checked = true;
    }
    return;
  }
  if (event.target.matches('[data-repeat-toggle]')) {
    const box = dialog.querySelector('[data-repeat-fields]');
    if (box) box.hidden = !event.target.checked;
    return;
  }
  if (event.target.matches('[data-repeat-frequency]')) {
    const weekly = dialog.querySelector('[data-repeat-weekly]');
    if (!weekly) return;
    const isWeekly = event.target.value === 'weekly';
    weekly.hidden = !isWeekly;
    if (isWeekly && !weekly.querySelector('input[name="repeatDays"]:checked')) {
      const anchor = dialog.querySelector('[name="deadline"]')?.value || dialog.querySelector('[name="startDate"]')?.value || studyDate();
      const box = weekly.querySelector('input[name="repeatDays"][value="' + dayOfWeek(anchor) + '"]');
      if (box) box.checked = true;
    }
    return;
  }
  if (!event.target.matches('[data-material-type]')) return;
  const isFile = event.target.value === 'file';
  const fileFields = dialog.querySelector('[data-file-fields]');
  const linkFields = dialog.querySelector('[data-link-fields]');
  const file = dialog.querySelector('[name="file"]');
  const url = dialog.querySelector('[name="url"]');
  const title = dialog.querySelector('[name="title"]');
  fileFields.hidden = !isFile;
  file.required = isFile;
  file.disabled = !isFile;
  linkFields.hidden = isFile;
  url.disabled = isFile;
  title.required = !isFile;
  title.placeholder = isFile ? 'Optional, defaults to the file name' : 'e.g. Lecture slides';
});

dialog.addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting) return;
  submitting = true;
  const errorOutput = dialog.querySelector('.form-error');
  errorOutput.hidden = true;
  const formData = new FormData(event.target);
  const buttons = [...event.target.querySelectorAll('button')];
  buttons.forEach(button => { button.disabled = true; });
  try {
    await submitHandler(formData);
    closeEditor();
  } catch (error) {
    notify(error.message, true);
    errorOutput.textContent = error.message;
    errorOutput.hidden = false;
  } finally {
    buttons.forEach(button => { button.disabled = false; });
    submitting = false;
  }
});
