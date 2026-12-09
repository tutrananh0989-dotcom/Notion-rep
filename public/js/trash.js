import { request } from './api.js';
import { openEditor } from './forms.js';
import { action, empty, hideToast, html, icon, option } from './ui.js';
import { pageHeading } from './views.js';

const typeLabels = { subject: 'Subject', task: 'Task', link: 'Link', file: 'File', inbox: 'Inbox' };
const typeIcons = { subject: 'book-open', task: 'list-todo', link: 'link-2', file: 'file-text', inbox: 'inbox' };
const dayMs = 24 * 60 * 60 * 1000;

function daysRemaining(entry) {
  const remaining = Math.ceil((Date.parse(entry.expiresAt) - Date.now()) / dayMs);
  return Number.isFinite(remaining) ? Math.max(0, remaining) : entry.daysRemaining ?? 0;
}

function formatDeleted(value) {
  const date = new Date(value);
  if (Number.isNaN(+date)) return '';
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function trashRow(entry) {
  const left = daysRemaining(entry);
  const parent = entry.itemType === 'subject' || entry.itemType === 'inbox' ? '' :
    entry.parentName ? 'From ' + entry.parentName + (entry.parentTrashId ? ' (also in Trash)' : '') : '';
  const meta = [parent, entry.detail, 'Deleted ' + formatDeleted(entry.deletedAt)].filter(Boolean).join(' · ');
  return '<li class="trash-row" data-trash-id="' + html(entry.id) + '">' +
    '<span class="material-icon tone-' + (entry.itemType === 'subject' ? 'lavender' : 'sage') + '">' + icon(typeIcons[entry.itemType]) + '</span>' +
    '<div class="trash-copy"><p><span class="trash-badge trash-type-' + html(entry.itemType) + '">' +
    html(typeLabels[entry.itemType] ?? entry.itemType) + '</span><strong>' + html(entry.name) + '</strong></p>' +
    '<small>' + html(meta) + '</small></div>' +
    '<span class="trash-remaining' + (left <= 3 ? ' trash-remaining-soon' : '') + '">' +
    left + (left === 1 ? ' day' : ' days') + ' left</span>' +
    '<div class="trash-actions">' + action('Restore', 'trash-restore', { id: entry.id, glyph: 'rotate-ccw' }) +
    action('Delete Permanently', 'trash-delete', { id: entry.id, glyph: 'trash-2', style: 'danger-text' }) + '</div></li>';
}

export function trashPage(data) {
  const entries = data.trash ?? [];
  const heading = pageHeading('Trash', 'Deleted items stay here for 30 days, then are removed permanently.', {
    art: '<span class="page-icon tone-gray">' + icon('trash-2') + '</span>',
    controls: entries.length ? action('Empty Trash', 'trash-empty', { glyph: 'trash-2', style: 'danger-text' }) : '',
  });
  if (!entries.length) {
    return heading + empty('trash-2', 'Trash is empty', 'Deleted subjects, tasks, materials, and Inbox entries wait here for 30 days so you can restore them.');
  }
  return heading + '<ul class="trash-list study-panel">' + entries.map(trashRow).join('') + '</ul>';
}

export function createTrashController({ getData, mutate, notify }) {
  const find = id => getData().trash?.find(entry => entry.id === id);

  function restoreRequest(id, subjectId) {
    return request('/trash/' + encodeURIComponent(id) + '/restore', {
      method: 'POST', body: subjectId ? { subjectId } : undefined,
    });
  }

  async function restore(id) {
    const entry = find(id);
    const label = entry ? '“' + entry.name + '”' : 'Item';
    try {
      await mutate(() => restoreRequest(id), 'Restored ' + label + '.');
    } catch (error) {
      if (error.code === 'parent-missing' && entry) return chooseSubject(entry);
      throw error;
    }
  }

  // The original subject is gone: restore into an active subject, or bring the old one back too.
  function chooseSubject(entry) {
    const data = getData();
    if (!data.subjects.length && !entry.parentTrashId) {
      return notify('There are no active subjects. Create a subject first, then restore this item.', true);
    }
    const parentOption = entry.parentTrashId
      ? '<option value="__parent__">Restore ' + html(entry.parentName ?? 'the original subject') + ' (deleted) too</option>'
      : '';
    openEditor({
      title: 'Choose a subject', submit: 'Restore here',
      content: '<p class="dialog-note full-field">The subject that held <strong>' + html(entry.name) +
        '</strong> is no longer active. Choose where to put it.</p>' +
        '<label class="field full-field"><span>Subject</span><select name="subjectId" required autofocus>' +
        parentOption + data.subjects.map(subject => option(subject.id, subject.name)).join('') + '</select></label>',
      onSubmit: form => {
        const choice = form.get('subjectId');
        if (choice !== '__parent__') return mutate(() => restoreRequest(entry.id, choice), 'Restored “' + entry.name + '”.');
        return mutate(async () => {
          await restoreRequest(entry.parentTrashId);
          return restoreRequest(entry.id);
        }, 'Restored “' + entry.name + '” with its subject.');
      },
    });
  }

  function confirmDelete(id) {
    const entry = find(id);
    if (!entry) return;
    openEditor({
      title: 'Delete permanently?', danger: true, submit: 'Delete permanently',
      content: '<p class="dialog-note full-field">Permanently delete <strong>' + html(entry.name) + '</strong>?' +
        (entry.itemType === 'file' || entry.itemType === 'subject' || entry.itemType === 'task' || entry.itemType === 'inbox'
          ? ' Any uploaded files will be removed from this device.' : '') + ' This cannot be undone.</p>',
      onSubmit: () => mutate(() => request('/trash/' + encodeURIComponent(id), { method: 'DELETE' }), 'Deleted permanently.'),
    });
  }

  function confirmEmpty() {
    const count = getData().trash?.length ?? 0;
    if (!count) return;
    openEditor({
      title: 'Empty Trash?', danger: true, submit: 'Empty Trash',
      content: '<p class="dialog-note full-field">Permanently delete ' + count + (count === 1 ? ' item' : ' items') +
        ' and any uploaded files they contain? This cannot be undone.</p>',
      onSubmit: () => mutate(() => request('/trash', { method: 'DELETE' }), 'Trash emptied.'),
    });
  }

  return {
    'trash-undo': id => {
      hideToast();
      return restore(id);
    },
    'trash-restore': id => restore(id),
    'trash-delete': confirmDelete,
    'trash-empty': confirmEmpty,
  };
}
