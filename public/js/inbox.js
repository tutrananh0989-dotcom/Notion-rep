import { request } from './api.js';
import { openEditor } from './forms.js';
import { capturedUrl } from './knowledge.js';
import { action, empty, formatDay, html, icon, notify, option, priorities, sizeLabel, subjectUrl } from './ui.js';
import { pageHeading } from './views.js';

export function captureBar(showLink = false) {
  return '<form id="quick-capture" class="quick-capture"><div class="capture-heading"><label for="capture-content">Quick Inbox</label>' +
    (showLink ? '<a class="text-link" href="#/inbox">Open Inbox ' + icon('arrow-right') + '</a>' : '') + '</div>' +
    '<div class="capture-controls"><input id="capture-content" name="content" maxlength="100000" ' +
    'placeholder="Capture a thought, paste a URL, or drop a file"><label class="button capture-file" title="Choose a file">' +
    icon('paperclip') + '<span>File</span><input class="sr-only" type="file" aria-label="Upload to Inbox"></label>' +
    '<button class="button primary" type="submit">Capture</button></div></form>';
}

export function inboxPage(data) {
  const entries = [...data.inbox].reverse().map(item => {
    const file = item.fileMeta;
    const title = html(item.content || file?.originalName);
    const href = item.url || (file && item.fileUrl + '?download=1');
    const content = href ? '<a href="' + html(href) + '" target="_blank" rel="noopener noreferrer">' + title + '</a>' : title;
    return '<li class="inbox-row"><span class="material-icon tone-' + (file ? 'sage' : 'lavender') + '">' +
      icon(file ? 'file-text' : item.url ? 'link-2' : 'notebook-pen') + '</span><div class="inbox-copy"><p>' + content +
      '</p><small>' + html([item.type === 'file' ? 'File · ' + sizeLabel(file.size) :
        item.type === 'link' ? 'Link' : 'Note', formatDay(item.createdAt.slice(0, 10))].join(' · ')) + '</small></div>' +
      '<div class="inbox-actions">' + action('Move to Subject', 'inbox-move', { id: item.id }) +
      action('Delete', 'inbox-delete', { id: item.id, glyph: 'trash-2', style: 'danger-text' }) + '</div></li>';
  }).join('');
  return pageHeading('Inbox', '', { art: '<span class="page-icon tone-sage">' + icon('inbox') + '</span>' }) +
    captureBar() + (entries ? '<ul class="inbox-list">' + entries + '</ul>' :
      empty('inbox', 'Your Inbox is empty', 'Capture something here and file it when you’re ready.'));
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
      await mutate(() => request('/inbox', { method: 'POST', body }), file ? 'File captured in Inbox.' : 'Captured in Inbox.', () => {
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
      const destinations = { task: 'Task', link: 'Saved Link', note: 'Append to Subject Notes', file: 'Subject File' };
      const types = file ? ['file', 'task'] : ['task', 'link', 'note'];
      const title = (file ? item.fileMeta.originalName : item.content).replace(/\s+/g, ' ').slice(0, 160);
      openEditor({
        title: 'Move to Subject', submit: 'Move item',
        content: '<label class="field"><span>Subject</span><select name="subjectId" required autofocus>' +
          data.subjects.map(subject => option(subject.id, subject.name)).join('') + '</select></label>' +
          '<label class="field"><span>Save as</span><select id="inbox-destination" name="type">' +
          types.map(type => option(type, destinations[type], defaultType)).join('') + '</select></label>' +
          '<label class="field full-field" data-destination-fields="task link file"><span>Title</span>' +
          '<input name="title" required maxlength="160" value="' + html(title) + '"></label>' +
          (file ? '' : '<label class="field full-field" data-destination-fields="link"' + (defaultType === 'link' ? '' : ' hidden') +
            '><span>Web URL</span><input name="url" type="url" required maxlength="2048" value="' +
            html(item.url || capturedUrl(item.content)) + '"' + (defaultType === 'link' ? '' : ' disabled') + '></label>') +
          '<label class="field" data-destination-fields="task"' + (defaultType === 'task' ? '' : ' hidden') +
          '><span>Deadline (optional)</span><input type="date" name="deadline"' + (defaultType === 'task' ? '' : ' disabled') + '></label>' +
          '<label class="field" data-destination-fields="task"' + (defaultType === 'task' ? '' : ' hidden') +
          '><span>Priority</span><select name="priority"' + (defaultType === 'task' ? '' : ' disabled') + '>' +
          priorities.map(value => option(value, value, 'Medium')).join('') + '</select></label>',
        onSubmit: async form => {
          const body = Object.fromEntries(form);
          if (body.type === 'note') await flushNotes(body.subjectId);
          await mutate(() => request('/inbox/' + id + '/move', { method: 'POST', body }), 'Moved to subject.');
        },
        focusAfterClose: () => document.querySelector('#capture-content'),
      });
    },
    'inbox-delete': id => {
      const item = getData().inbox.find(entry => entry.id === id);
      if (!item) return;
      openEditor({
        title: 'Delete Inbox entry?', submit: 'Delete entry', danger: true,
        content: '<p class="dialog-note full-field">' + (item.type === 'file' ?
          'This deletes the Inbox entry and its uploaded file.' : 'This deletes the entry from your Inbox.') + '</p>',
        onSubmit: () => mutate(() => request('/inbox/' + id, { method: 'DELETE' }), 'Inbox entry deleted.'),
        focusAfterClose: () => document.querySelector('#capture-content'),
      });
    },
  };
}
