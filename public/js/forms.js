import { colors, html, icon, notify, option, priorities, refreshIcons, statuses, subjectIcons } from './ui.js';
import { colorLabel, priorityLabel, statusLabel, subjectIconLabel, t, weekdayShort } from './i18n.js';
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

function select(name, items, current, labelOf = item => item) {
  return '<select id="editor-' + name + '" name="' + name + '">' + items.map(item => option(item, labelOf(item), current)).join('') + '</select>';
}

export function subjectForm(subject = {}) {
  const palette = Object.keys(colors).map(color => {
    const label = colorLabel(color);
    return '<label class="color-choice"><input type="radio" name="color" value="' + color + '"' +
      ((subject.color || 'sage') === color ? ' checked' : '') + ' aria-label="' + html(label) +
      '"><span class="color-swatch tone-' + color + '" title="' + html(label) + '"></span></label>';
  }).join('');
  return field('name', t('form.name'), input('name', subject.name, 'maxlength="100" required autofocus placeholder="' + html(t('form.namePlaceholder')) + '"')) +
    field('icon', t('form.iconOrEmoji'), input('icon', subject.icon ?? 'book-open', 'list="subject-icons" maxlength="32"')) +
    '<datalist id="subject-icons">' + Object.keys(subjectIcons).map(code => option(code, subjectIconLabel(code))).join('') + '</datalist>' +
    '<fieldset class="color-field"><legend>' + html(t('form.colorTag')) + '</legend><div class="color-options">' + palette + '</div></fieldset>' +
    field('description', t('form.description'), textarea('description', subject.description, 'maxlength="400" rows="2" placeholder="' + html(t('form.descriptionPlaceholder')) + '"'), 'full-field') +
    field('notes', t('form.notes'), textarea('notes', subject.notes, 'data-subject-editor maxlength="100000" rows="3" placeholder="' + html(t('form.notesPlaceholder')) + '"'), 'full-field');
}

export function taskForm(subjects, task = {}) {
  const subjectOptions = subjects.map(item => option(item.id, item.name, task.subjectId)).join('');
  const repeating = isRecurring(task);
  const frequency = task.recurrence?.frequency || 'daily';
  const defaultDay = dayOfWeek(task.deadline || task.startDate || studyDate());
  const selectedDays = task.recurrence?.daysOfWeek?.length ? task.recurrence.daysOfWeek : [defaultDay];
  const frequencyOptions = [
    ['daily', t('recurrence.daily')],
    ['weekdays', t('recurrence.weekdaysFull')],
    ['weekly', t('recurrence.weekly')],
  ].map(([value, label]) => option(value, label, frequency)).join('');
  const dayPills = shortWeekdays.map((_label, index) =>
    '<label class="weekday-pill"><input type="checkbox" name="repeatDays" value="' + index + '"' +
    (selectedDays.includes(index) ? ' checked' : '') + '><span>' + html(weekdayShort(index)) + '</span></label>').join('');
  const lastCompleted = task.recurrence?.lastCompletedDate
    ? '<small class="repeat-last-done">' + html(t('recurrence.lastCompleted', { date: task.recurrence.lastCompletedDate })) + '</small>'
    : '';
  return field('title', t('form.title'), input('title', task.title, 'maxlength="160" required autofocus placeholder="' + html(t('form.taskTitlePlaceholder')) + '"'), 'full-field') +
    field('subjectId', t('form.subject'), '<select id="editor-subjectId" name="subjectId" required>' + subjectOptions + '</select>', 'full-field') +
    field('status', t('form.status'), select('status', statuses, task.status || 'Not Started', statusLabel)) +
    field('priority', t('form.priority'), select('priority', priorities, task.priority || 'Medium', priorityLabel)) +
    field('startDate', t('form.startDate'), input('startDate', task.startDate, 'type="date"')) +
    field('deadline', t('form.deadline'), input('deadline', task.deadline, 'type="date"')) +
    field('estimatedMinutes', t('form.estimatedMinutes'), input('estimatedMinutes', task.estimatedMinutes, 'type="number" min="0" max="9007199254740991" step="1" placeholder="' + html(t('form.estimatedPlaceholder')) + '"'), 'full-field') +
    '<div class="repeat-box full-field"><label class="repeat-toggle"><input type="checkbox" id="editor-repeatEnabled" name="repeatEnabled" value="1" data-repeat-toggle' +
    (repeating ? ' checked' : '') + '>' + icon('repeat') + '<span>' + html(t('recurrence.repeatTask')) + '</span></label>' +
    '<div class="repeat-fields" data-repeat-fields' + (repeating ? '' : ' hidden') + '>' +
    '<div class="field"><label for="editor-repeatFrequency">' + html(t('recurrence.frequency')) + '</label><select id="editor-repeatFrequency" name="repeatFrequency" data-repeat-frequency>' +
    frequencyOptions + '</select></div>' +
    '<fieldset class="repeat-weekdays" data-repeat-weekly' + (frequency === 'weekly' ? '' : ' hidden') +
    '><legend>' + html(t('recurrence.daysOfWeek')) + '</legend><div class="weekday-pills">' + dayPills + '</div></fieldset>' +
    lastCompleted + '</div></div>' +
    field('notes', t('form.notes'), textarea('notes', task.notes, 'maxlength="100000" rows="3" placeholder="' + html(t('form.taskNotesPlaceholder')) + '"'), 'full-field');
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
    '<label class="field"><span>' + html(t('form.taskTitle')) + '</span><input name="title" maxlength="160" required placeholder="' + html(t('form.taskTitlePlaceholder')) + '"></label>' +
    '<label class="field"><span>' + html(t('form.subject')) + '</span><select name="subjectId" required>' +
    subjects.map(subject => option(subject.id, subject.name, subjectId)).join('') + '</select></label>' +
    '<label class="field"><span>' + html(t('form.startDate')) + '</span><input name="startDate" type="date"></label>' +
    '<label class="field"><span>' + html(t('form.deadline')) + '</span><input name="deadline" type="date"></label>' +
    '<label class="field"><span>' + html(t('form.priority')) + '</span><select name="priority">' +
    priorities.map(priority => option(priority, priorityLabel(priority), 'Medium')).join('') + '</select></label>' +
    '<p class="form-error full-field" role="alert" hidden></p><div class="roadmap-form-actions full-field">' +
    '<button type="button" class="button" data-action="roadmap-cancel-add">' + html(t('common.cancel')) + '</button>' +
    '<button type="submit" class="button primary">' + html(t('common.addTask')) + '</button></div></form>';
}

export function materialForm(subject, tasks, resource = {}, editing = false, lockedTaskId) {
  const typeControl = editing ? '' : field('type', t('form.materialType'),
    '<select id="editor-type" name="type" data-material-type>' + option('link', t('form.webLink'), 'link') +
    option('file', t('form.localFile')) + '</select>', 'full-field');
  const attachmentControls = '<input type="hidden" name="subjectId" value="' + html(subject.id) + '">' +
    (lockedTaskId ? '<input type="hidden" name="taskId" value="' + html(lockedTaskId) + '">' :
      field('taskId', t('form.attachTo'), '<select id="editor-taskId" name="taskId">' +
        option('', t('form.subjectOnly'), resource.taskId ?? '') +
        tasks.map(task => option(task.id, task.title, resource.taskId)).join('') + '</select>', 'full-field'));
  const url = field('url', t('form.webUrl'),
    input('url', resource.url, 'type="url" maxlength="2048" required placeholder="https://example.com"'), 'full-field');
  return typeControl +
    field('title', t('form.title'), input('title', resource.title, 'maxlength="255" required placeholder="' + html(t('form.materialTitlePlaceholder')) + '"'), 'full-field') +
    (editing ? (resource.type === 'link' ? url : '') :
      '<div data-link-fields class="full-field">' + url + '</div><div data-file-fields class="full-field" hidden>' +
      field('file', t('form.uploadFile'), '<input id="editor-file" type="file" name="file" disabled><small>' + html(t('form.maxFileSizeHint')) + '</small>') + '</div>') +
    field('category', t('form.category'), input('category', resource.category, 'maxlength="60" placeholder="' + html(t('form.categoryPlaceholder')) + '"'), 'full-field') +
    attachmentControls;
}

export function importForm() {
  return '<p class="dialog-note full-field">' + html(t('form.backupNote')) + '</p>' +
    field('backup', t('form.backupFile'), '<input id="editor-backup" type="file" name="backup" accept=".json,application/json" required autofocus>', 'full-field');
}

export function videoForm(video = {}) {
  return field('title', t('form.title'), input('title', video.title, 'maxlength="160" required autofocus placeholder="' + html(t('form.videoTitlePlaceholder')) + '"'), 'full-field') +
    field('url', t('form.youtubeUrl'), input('url', video.url, 'type="url" maxlength="2048" required placeholder="https://www.youtube.com/watch?v=…"'), 'full-field');
}

export function quoteForm(quote = {}) {
  return field('quote', t('form.quote'), '<textarea id="editor-quote" name="text" rows="4" maxlength="400" required autofocus>' +
    html(quote.text) + '</textarea>', 'full-field') +
    field('author', t('form.authorOptional'), input('author', quote.author, 'maxlength="100"'), 'full-field');
}

export function studySubjects(subjects, current) {
  return option('', t('form.chooseSubject'), current) + subjects.map(subject => option(subject.id, subject.name, current)).join('');
}

export function studyTasks(tasks, subjectId, current) {
  return option('', t('form.noTask'), current) + tasks
    .filter(task => task.subjectId === subjectId)
    .map(task => option(task.id, task.title, current)).join('');
}

export function manualSessionForm(data, date = studyDate()) {
  return field('study-date', t('form.studyDate'), '<input id="editor-study-date" name="date" type="date" value="' +
    html(date) + '" max="' + studyDate() + '" required autofocus>') +
    field('study-minutes', t('form.minutesStudied'), '<input id="editor-study-minutes" name="durationMinutes" type="number" min="1" max="1440" step="1" required>') +
    field('study-subject', t('form.subject'), '<select id="editor-study-subject" name="subjectId" required>' +
    studySubjects(data.subjects, '') + '</select>', 'full-field') +
    field('study-task', t('form.taskOptional'), '<select id="editor-study-task" name="taskId" disabled>' +
    studyTasks(data.tasks, '', '') + '</select>', 'full-field');
}

export function reviewItemForm(subjects, defaultSubjectId = '') {
  const subjectOptions = subjects.map(item => option(item.id, item.name, defaultSubjectId)).join('');
  return field('review-title', t('form.topicToReview'), input('title', '', 'maxlength="200" required autofocus placeholder="' + html(t('form.topicPlaceholder')) + '"'), 'full-field') +
    field('review-subject', t('form.subject'), '<select id="editor-review-subject" name="subjectId" required>' + subjectOptions + '</select>', 'full-field') +
    field('review-date', t('form.firstReviewDate'), input('nextReviewDate', studyDate(), 'type="date" required'), 'full-field');
}

export function studyGoalsForm(goals = { dailyMinutes: 120, weeklyMinutes: 720 }) {
  return field('goal-daily', t('form.dailyGoalMinutes'), input('dailyMinutes', goals.dailyMinutes ?? 120, 'type="number" min="1" max="1440" step="5" required autofocus'), 'full-field') +
    field('goal-weekly', t('form.weeklyGoalMinutes'), input('weeklyMinutes', goals.weeklyMinutes ?? 720, 'type="number" min="1" max="10080" step="15" required'), 'full-field');
}

export function openEditor({ title, content, submit = t('common.saveChanges'), danger = false, deleteAction, onSubmit, focusAfterClose }) {
  if (dialog.open) return;
  returnFocus = document.activeElement;
  fallbackFocus = focusAfterClose;
  submitHandler = onSubmit;
  dialog.innerHTML = '<form class="editor-form"><header class="dialog-header"><h2 id="dialog-heading">' + html(title) +
    '</h2><button type="button" class="icon-button" data-close-editor aria-label="' + html(t('common.closeDialog')) + '" title="' + html(t('common.closeDialog')) + '">' +
    icon('x') + '</button></header><div class="dialog-body">' + content +
    '<p class="form-error full-field" role="alert" hidden></p></div><footer class="dialog-footer">' +
    (deleteAction ? '<button type="button" class="button danger-text dialog-delete" data-delete-editor>' + icon('trash-2') +
      ' ' + html(t('common.delete')) + '</button>' : '') + '<button type="button" class="button" data-close-editor' +
    (danger ? ' autofocus' : '') + '>' + html(t('common.cancel')) + '</button><button class="button ' +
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
  title.placeholder = isFile ? t('form.fileTitlePlaceholder') : t('form.materialTitlePlaceholder');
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
