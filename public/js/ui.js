import { fallbackIcons } from './icons.js';
import { getLocale, priorityLabel, statusLabel, t } from './i18n.js';
import { isRecurring, recurrenceSummary } from './planner.js';

export const statuses = ['Not Started', 'In Progress', 'Needs Review', 'Done'];
export const priorities = ['Low', 'Medium', 'High'];
export const colors = {
  sage: 'Sage', lavender: 'Lavender', peach: 'Peach', sky: 'Sky', rose: 'Rose', gray: 'Gray',
};
export const subjectIcons = {
  'book-open': 'Book', 'code-xml': 'Code', palette: 'Palette', 'notebook-pen': 'Notebook',
  flask: 'Lab', languages: 'Languages', globe: 'Globe', calculator: 'Calculator', music: 'Music',
  graduation: 'Graduation',
};
const symbols = {
  flask: 'flask-conical', graduation: 'graduation-cap',
};

const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function html(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => escapes[character]);
}

export function icon(name) {
  return '<i data-lucide="' + html(name) + '" aria-hidden="true"></i>';
}

export function refreshIcons() {
  if (globalThis.lucide?.createIcons) {
    globalThis.lucide.createIcons();
    return;
  }
  for (const placeholder of document.querySelectorAll('i[data-lucide]')) {
    const svg = fallbackIcons[placeholder.dataset.lucide];
    if (svg) placeholder.outerHTML = svg;
  }
}

let toastTimer;
export function hideToast() {
  const toast = document.querySelector('#toast');
  if (!toast) return;
  clearTimeout(toastTimer);
  toast.hidePopover?.();
  toast.hidden = true;
}

export function notify(message, failed = false, toastAction = null) {
  const toast = document.querySelector('#toast');
  const button = toastAction ? '<button type="button" class="toast-action' + (toastAction.prominent ? ' toast-action-prominent' : '') +
    '" data-action="' + html(toastAction.action) + '"' +
    (toastAction.id ? ' data-id="' + html(toastAction.id) + '"' : '') + '>' + html(toastAction.label) + '</button>' : '';
  toast.innerHTML = icon(failed ? 'circle-alert' : 'circle-check') + '<span>' + html(message) + '</span>' + button;
  toast.classList.toggle('toast-error', failed);
  toast.classList.toggle('toast-interactive', Boolean(toastAction));
  toast.hidden = false;
  toast.showPopover?.();
  refreshIcons();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, toastAction?.duration ?? (failed || toastAction ? 6500 : 3200));
}

export const undoDurationMs = 8000;

// Bottom toast shown after a soft delete; "Undo" restores the Trash entry in place.
export function notifyDeleted(name, trashId) {
  const text = String(name ?? '').replace(/\s+/g, ' ').trim() || t('common.item');
  const label = text.length > 60 ? text.slice(0, 59) + '…' : text;
  const msg = t('common.deletedToast', { name: label });
  if (!trashId) return notify(msg);
  notify(msg, false, {
    label: t('common.undo'), action: 'trash-undo', id: trashId, duration: undoDurationMs, prominent: true,
  });
}

export function subjectMark(subject, size = '') {
  const name = subject.icon || 'book-open';
  const art = Object.hasOwn(subjectIcons, name) ? icon(symbols[name] || name) : html(name);
  const color = Object.hasOwn(colors, subject.color) ? subject.color : 'gray';
  return '<span class="subject-mark tone-' + color + ' ' + size + '" aria-hidden="true">' + art + '</span>';
}

export function subjectUrl(id, tab = 'tasks') {
  return '#/subjects/' + encodeURIComponent(id) + (tab === 'tasks' ? '' : '/' + tab);
}

export function option(value, label = value, current) {
  return '<option value="' + html(value) + '"' + (current === value ? ' selected' : '') + '>' + html(label) + '</option>';
}

export function action(label, name, { glyph, id, style = '', title = label } = {}) {
  return '<button type="button" class="button ' + style + '" data-action="' + html(name) + '"' +
    (id ? ' data-id="' + html(id) + '"' : '') + ' title="' + html(title) + '">' +
    (glyph ? icon(glyph) : '') + '<span>' + html(label) + '</span></button>';
}

export function iconAction(label, name, glyph, id) {
  return '<button type="button" class="icon-button" data-action="' + html(name) + '" data-id="' + html(id) +
    '" aria-label="' + html(label) + '" title="' + html(label) + '">' + icon(glyph) + '</button>';
}

export function empty(glyph, title, description, controls = '') {
  return '<div class="empty-state"><span class="empty-icon">' + icon(glyph) +
    '</span><h2>' + html(title) + '</h2><p>' + html(description) + '</p>' + controls + '</div>';
}

export function dateKey(offset = 0) {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}

export function formatDay(value) {
  if (!value) return '—';
  const date = new Date(value + 'T00:00:00');
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return date.toLocaleDateString(getLocale(), { month: 'short', day: 'numeric', year });
}

export function dueLabel(deadline) {
  if (deadline === dateKey()) return t('common.today');
  if (deadline === dateKey(1)) return t('common.tomorrow');
  return formatDay(deadline);
}

export function sizeLabel(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

export function priorityBadge(priority) {
  return '<span class="badge priority-' + html(priority.toLowerCase()) + '"><span class="badge-dot"></span>' + html(priorityLabel(priority)) + '</span>';
}

export function statusBadge(status) {
  const name = { 'Not Started': 'waiting', 'In Progress': 'progress', 'Needs Review': 'review', Done: 'done' }[status] || 'waiting';
  return '<span class="badge task-' + html(name) + '"><span class="badge-dot"></span>' + html(statusLabel(status)) + '</span>';
}

export function recurrenceBadge(task, compact = false) {
  if (!isRecurring(task)) return '';
  const summary = recurrenceSummary(task.recurrence);
  const label = compact ? (t('recurrence.' + task.recurrence.frequency) || t('recurrence.repeats')) : summary;
  return '<span class="badge repeat-badge" title="' + html(t('recurrence.repeatsPrefix', { summary })) + '">' +
    icon('repeat') + '<span>' + html(label) + '</span></span>';
}
