import { request } from './api.js';
import { openEditor } from './forms.js';
import { getLocale, t, trashTypeLabel } from './i18n.js';
import { action, empty, hideToast, html, icon, option } from './ui.js';
import { pageHeading } from './views.js';

const typeIcons = { subject: 'book-open', task: 'list-todo', link: 'link-2', file: 'file-text', inbox: 'inbox' };
const dayMs = 24 * 60 * 60 * 1000;

function daysRemaining(entry) {
  const remaining = Math.ceil((Date.parse(entry.expiresAt) - Date.now()) / dayMs);
  return Number.isFinite(remaining) ? Math.max(0, remaining) : entry.daysRemaining ?? 0;
}

function formatDeleted(value) {
  const date = new Date(value);
  if (Number.isNaN(+date)) return '';
  return new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function trashRow(entry) {
  const left = daysRemaining(entry);
  const parent = entry.itemType === 'subject' || entry.itemType === 'inbox' ? '' :
    entry.parentName ? (entry.parentTrashId ? t('trash.alsoInTrash', { name: entry.parentName }) : t('trash.fromParent', { name: entry.parentName })) : '';
  const meta = [parent, entry.detail, t('trash.deletedOn', { date: formatDeleted(entry.deletedAt) })].filter(Boolean).join(' · ');
  const leftLabel = left === 1 ? t('trash.dayLeftOne') : t('trash.dayLeftMany', { count: left });
  return '<li class="trash-row" data-trash-id="' + html(entry.id) + '">' +
    '<span class="material-icon tone-' + (entry.itemType === 'subject' ? 'lavender' : 'sage') + '">' + icon(typeIcons[entry.itemType]) + '</span>' +
    '<div class="trash-copy"><p><span class="trash-badge trash-type-' + html(entry.itemType) + '">' +
    html(trashTypeLabel(entry.itemType)) + '</span><strong>' + html(entry.name) + '</strong></p>' +
    '<small>' + html(meta) + '</small></div>' +
    '<span class="trash-remaining' + (left <= 3 ? ' trash-remaining-soon' : '') + '">' + html(leftLabel) + '</span>' +
    '<div class="trash-actions">' + action(t('common.restore'), 'trash-restore', { id: entry.id, glyph: 'rotate-ccw' }) +
    action(t('trash.deletePermanently'), 'trash-delete', { id: entry.id, glyph: 'trash-2', style: 'danger-text' }) + '</div></li>';
}

export function trashPage(data) {
  const entries = data.trash ?? [];
  const heading = pageHeading(t('trash.title'), t('trash.subtitle'), {
    art: '<span class="page-icon tone-gray">' + icon('trash-2') + '</span>',
    controls: entries.length ? action(t('trash.emptyBtn'), 'trash-empty', { glyph: 'trash-2', style: 'danger-text' }) : '',
  });
  if (!entries.length) {
    return heading + empty('trash-2', t('trash.emptyTitle'), t('trash.emptyDesc'));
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
    const label = entry ? '“' + entry.name + '”' : t('common.item');
    try {
      await mutate(() => restoreRequest(id), t('trash.restored', { label }));
    } catch (error) {
      if (error.code === 'parent-missing' && entry) return chooseSubject(entry);
      throw error;
    }
  }

  // The original subject is gone: restore into an active subject, or bring the old one back too.
  function chooseSubject(entry) {
    const data = getData();
    if (!data.subjects.length && !entry.parentTrashId) {
      return notify(t('trash.noActiveSubjects'), true);
    }
    const parentOption = entry.parentTrashId
      ? '<option value="__parent__">' + html(t('trash.restoreParentToo', { name: entry.parentName ?? t('trash.originalSubjectFallback') })) + '</option>'
      : '';
    openEditor({
      title: t('trash.chooseSubjectTitle'), submit: t('trash.restoreHere'),
      content: '<p class="dialog-note full-field">' + t('trash.parentMissingPrompt', { name: '<strong>' + html(entry.name) + '</strong>' }) + '</p>' +
        '<label class="field full-field"><span>' + html(t('form.subject')) + '</span><select name="subjectId" required autofocus>' +
        parentOption + data.subjects.map(subject => option(subject.id, subject.name)).join('') + '</select></label>',
      onSubmit: form => {
        const choice = form.get('subjectId');
        if (choice !== '__parent__') return mutate(() => restoreRequest(entry.id, choice), t('trash.restored', { label: '“' + entry.name + '”' }));
        return mutate(async () => {
          await restoreRequest(entry.parentTrashId);
          return restoreRequest(entry.id);
        }, t('trash.restoredWithSubject', { name: entry.name }));
      },
    });
  }

  function confirmDelete(id) {
    const entry = find(id);
    if (!entry) return;
    openEditor({
      title: t('trash.deleteConfirmTitle'), danger: true, submit: t('trash.deleteConfirmSubmit'),
      content: '<p class="dialog-note full-field">' + t('trash.deleteConfirmBody', { name: '<strong>' + html(entry.name) + '</strong>' }) +
        (entry.itemType === 'file' || entry.itemType === 'subject' || entry.itemType === 'task' || entry.itemType === 'inbox'
          ? html(t('trash.deleteConfirmFiles')) : '') + html(t('trash.cannotUndo')) + '</p>',
      onSubmit: () => mutate(() => request('/trash/' + encodeURIComponent(id), { method: 'DELETE' }), t('trash.deletedPermanently')),
    });
  }

  function confirmEmpty() {
    const count = getData().trash?.length ?? 0;
    if (!count) return;
    openEditor({
      title: t('trash.emptyConfirmTitle'), danger: true, submit: t('trash.emptyBtn'),
      content: '<p class="dialog-note full-field">' + html(count === 1 ? t('trash.emptyConfirmBodyOne') : t('trash.emptyConfirmBodyMany', { count })) + '</p>',
      onSubmit: () => mutate(() => request('/trash', { method: 'DELETE' }), t('trash.emptied')),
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
