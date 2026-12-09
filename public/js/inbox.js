import { request, softDelete } from './api.js';
import { openEditor } from './forms.js';
import { priorityLabel, t } from './i18n.js';
import { capturedUrl } from './knowledge.js';
import { action, empty, formatDay, html, icon, notify, notifyDeleted, option, priorities, sizeLabel, subjectUrl } from './ui.js';
import { pageHeading } from './views.js';

export function captureBar(showLink = false) {
  return '<form id="quick-capture" class="quick-capture"><div class="capture-heading"><label for="capture-content">' + html(t('inbox.quickInbox')) + '</label>' +
    (showLink ? '<a class="text-link" href="#/inbox">' + html(t('inbox.openInbox')) + ' ' + icon('arrow-right') + '</a>' : '') + '</div>' +
    '<div class="capture-controls"><input id="capture-content" name="content" maxlength="100000" ' +
    'placeholder="' + html(t('inbox.placeholder')) + '"><label class="button capture-file" title="' + html(t('inbox.chooseFile')) + '">' +
    icon('paperclip') + '<span>' + html(t('inbox.fileBtn')) + '</span><input class="sr-only" type="file" aria-label="' + html(t('inbox.uploadAria')) + '"></label>' +
    '<button class="button primary" type="submit">' + html(t('inbox.captureBtn')) + '</button></div></form>';
}

export function inboxPage(data) {
  const entries = [...data.inbox].reverse().map(item => {
    const file = item.fileMeta;
    const title = html(item.content || file?.originalName);
    const href = item.url || (file && item.fileUrl + '?download=1');
    const content = href ? '<a href="' + html(href) + '" target="_blank" rel="noopener noreferrer">' + title + '</a>' : title;
    return '<li class="inbox-row"><span class="material-icon tone-' + (file ? 'sage' : 'lavender') + '">' +
      icon(file ? 'file-text' : item.url ? 'link-2' : 'notebook-pen') + '</span><div class="inbox-copy"><p>' + content +
      '</p><small>' + html([item.type === 'file' ? t('inbox.typeFile') + ' · ' + sizeLabel(file.size) :
        item.type === 'link' ? t('inbox.typeLink') : t('inbox.typeNote'), formatDay(item.createdAt.slice(0, 10))].join(' · ')) + '</small></div>' +
      '<div class="inbox-actions">' + action(t('inbox.moveToSubject'), 'inbox-move', { id: item.id }) +
      action(t('common.delete'), 'inbox-delete', { id: item.id, glyph: 'trash-2', style: 'danger-text' }) + '</div></li>';
  }).join('');
  return pageHeading(t('nav.inbox'), '', { art: '<span class="page-icon tone-sage">' + icon('inbox') + '</span>' }) +
    captureBar() + (entries ? '<ul class="inbox-list">' + entries + '</ul>' :
      empty('inbox', t('inbox.emptyTitle'), t('inbox.emptyDesc')));
}

export function createInbox({ getData, mutate, openSubjectForm, flushNotes }) {
  let capturing = false;

  async function capture(file) {
    const form = document.querySelector('#quick-capture');
    if (!form || capturing) return;
    const input = form.elements.content;
    const content = file ? '' : input.value.trim();
    if (!content && !file) return input.focus();
    capturing = true;
    form.querySelector('button').disabled = true;
    const raw = input.value;
    const body = file ? new FormData() : { content };
    if (file) body.set('file', file);
    try {
      await mutate(() => request('/inbox', { method: 'POST', body }), file ? t('toast.fileCapturedToInbox') : t('toast.capturedToInbox'), () => {
        const current = document.querySelector('#capture-content');
        if (content && current?.value === raw) current.value = '';
      });
    } catch (error) {
      notify(error.message, true);
    } finally {
      capturing = false;
      const current = document.querySelector('#quick-capture');
      if (current) current.querySelector('button').disabled = false;
      const upload = current?.querySelector('[type="file"]');
      if (upload) upload.value = '';
    }
  }

  document.addEventListener('submit', event => {
    if (event.target.id !== 'quick-capture') return;
    event.preventDefault();
    void capture();
  });
  document.addEventListener('change', event => {
    if (event.target.matches('#quick-capture input[type="file"]') && event.target.files[0]) void capture(event.target.files[0]);
    if (event.target.id !== 'inbox-destination') return;
    const type = event.target.value;
    for (const group of event.target.form.querySelectorAll('[data-destination-fields]')) {
      group.hidden = !group.dataset.destinationFields.split(' ').includes(type);
      for (const control of group.querySelectorAll('input, select')) control.disabled = group.hidden;
    }
  });
  for (const type of ['dragover', 'dragleave', 'drop']) {
    document.addEventListener(type, event => {
      const form = event.target.closest('#quick-capture');
      if (!form || !event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      if (type === 'dragleave' && form.contains(event.relatedTarget)) return;
      form.classList.toggle('capture-drop', type === 'dragover');
      if (type === 'drop') {
        if (event.dataTransfer.files.length > 1) return notify('Drop one file at a time.', true);
        if (event.dataTransfer.files[0]) void capture(event.dataTransfer.files[0]);
      }
    });
  }

  return {
    'inbox-move': id => {
      const data = getData();
      const item = data.inbox.find(entry => entry.id === id);
      if (!item) return;
      if (!data.subjects.length) return openSubjectForm();
      const file = item.type === 'file';
      const defaultType = file ? 'file' : item.type === 'link' ? 'link' : 'task';
      const destinations = { task: t('inbox.destTask'), link: t('inbox.destLink'), note: t('inbox.destNote'), file: t('inbox.destFile') };
      const types = file ? ['file', 'task'] : ['task', 'link', 'note'];
      const title = (file ? item.fileMeta.originalName : item.content).replace(/\s+/g, ' ').slice(0, 160);
      openEditor({
        title: t('inbox.moveToSubject'), submit: t('inbox.moveItem'),
        content: '<label class="field"><span>' + html(t('form.subject')) + '</span><select name="subjectId" required autofocus>' +
          data.subjects.map(subject => option(subject.id, subject.name)).join('') + '</select></label>' +
          '<label class="field"><span>' + html(t('inbox.saveAs')) + '</span><select id="inbox-destination" name="type">' +
          types.map(type => option(type, destinations[type], defaultType)).join('') + '</select></label>' +
          '<label class="field full-field" data-destination-fields="task link file"><span>' + html(t('form.title')) + '</span>' +
          '<input name="title" required maxlength="160" value="' + html(title) + '"></label>' +
          (file ? '' : '<label class="field full-field" data-destination-fields="link"' + (defaultType === 'link' ? '' : ' hidden') +
            '><span>' + html(t('form.webUrl')) + '</span><input name="url" type="url" required maxlength="2048" value="' +
            html(item.url || capturedUrl(item.content)) + '"' + (defaultType === 'link' ? '' : ' disabled') + '></label>') +
          '<label class="field" data-destination-fields="task"' + (defaultType === 'task' ? '' : ' hidden') +
          '><span>' + html(t('inbox.deadlineOptional')) + '</span><input type="date" name="deadline"' + (defaultType === 'task' ? '' : ' disabled') + '></label>' +
          '<label class="field" data-destination-fields="task"' + (defaultType === 'task' ? '' : ' hidden') +
          '><span>' + html(t('form.priority')) + '</span><select name="priority"' + (defaultType === 'task' ? '' : ' disabled') + '>' +
          priorities.map(value => option(value, priorityLabel(value), 'Medium')).join('') + '</select></label>',
        onSubmit: async form => {
          const body = Object.fromEntries(form);
          if (body.type === 'note') await flushNotes(body.subjectId);
          await mutate(() => request('/inbox/' + id + '/move', { method: 'POST', body }), t('toast.movedToSubject'));
        },
        focusAfterClose: () => document.querySelector('#capture-content'),
      });
    },
    'inbox-delete': id => {
      const item = getData().inbox.find(entry => entry.id === id);
      if (!item) return;
      // Soft delete: the entry (and any uploaded file) moves to the Trash with an instant Undo.
      let trashId;
      return mutate(async () => {
        trashId = await softDelete('/inbox/' + id);
      }).then(() => notifyDeleted(item.type === 'file' ? item.fileMeta.originalName : item.content, trashId));
    },
  };
}
