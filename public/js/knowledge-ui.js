import { readingStatusLabel, t } from './i18n.js';
import { maxTagLength, readingStatuses } from './knowledge.js';
import { html, icon, subjectMark, subjectUrl } from './ui.js';

export function tagCounts(data) {
  const counts = new Map();
  for (const item of [...data.tasks, ...data.resources]) {
    for (const tag of item.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  return [...counts].sort(([a], [b]) => a.localeCompare(b));
}

export function tagUrl(tag) {
  return '#/tags/' + encodeURIComponent(tag);
}

export function materialUrl(item, preview = false) {
  return subjectUrl(item.subjectId, 'materials') + '/' + item.id + (preview ? '/preview' : '');
}

export function tagLinks(tags, counts) {
  return tags.map(tag => '<a class="tag-chip" href="' + tagUrl(tag) + '">#' + html(tag) +
    (counts ? '<span>' + counts.get(tag) + '</span>' : '') + '</a>').join('');
}

export function tagEditor(item, collection, suffix = '') {
  const key = collection + '-' + item.id + suffix;
  return '<form class="tag-editor" data-tags-for="' + html(item.id) + '" data-collection="' + collection + '">' +
    item.tags.map(tag => '<span class="tag-chip"><a href="' + tagUrl(tag) + '">#' + html(tag) + '</a>' +
      '<button type="button" data-action="remove-tag" data-id="' + html(tag) + '" aria-label="' + html(t('tags.removeTag', { tag })) +
      '" title="' + html(t('tags.removeTag', { tag })) + '">' + icon('x') + '</button></span>').join('') +
    '<div class="tag-input"><input id="tag-' + html(key) + '" name="tag" list="workspace-tags" autocomplete="off" ' +
    'aria-label="' + html(t('tags.addTagLabel')) + '" placeholder="' + html(t('tags.addTagPlaceholder')) + '" maxlength="' + (maxTagLength + 1) + '" required>' +
    '<button type="submit" class="icon-button" aria-label="' + html(t('tags.addTagLabel')) + '" title="' + html(t('tags.addTagLabel')) + '">' + icon('plus') + '</button></div></form>';
}

export function readingBadge(item) {
  const index = readingStatuses.indexOf(item.readingStatus);
  const label = readingStatusLabel(item.readingStatus);
  return '<button type="button" class="badge reading-status reading-' + index + '" data-action="cycle-reading" data-id="' +
    html(item.id) + '" title="' + html(t('subject.cycleReadingStatus', { status: label })) +
    '"><span class="badge-dot"></span>' + html(label) + '</button>';
}

export function parentSubject(subject) {
  return '<a class="tag-subject" href="' + subjectUrl(subject.id) + '">' +
    subjectMark(subject, 'small-mark') + '<span>' + html(subject.name) + '</span></a>';
}
