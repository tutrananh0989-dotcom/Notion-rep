import { request } from './api.js';
import { openEditor, reviewItemForm } from './forms.js';
import { materialUrl } from './knowledge-ui.js';
import {
  daysBetween, intervalForStage, isoWeekKey, isoWeekRange,
  maxReviewStage, reviewIntervals, splitReviewQueue,
} from './retention.js';
import { studyDate } from './study.js';
import { action, empty, formatDay, html, icon, iconAction, subjectMark, subjectUrl } from './ui.js';
import { pageHeading } from './views.js';

const sourceLabels = {
  note: ['Note', 'notebook-pen'],
  link: ['Link', 'link-2'],
  file: ['File', 'file-text'],
  custom: ['Topic', 'sparkles'],
};

export function dueReviewCount(data, today = studyDate()) {
  return (data?.reviewQueue ?? []).filter(item => item.nextReviewDate <= today).length;
}

export function isQueuedSource(data, refType, refId) {
  return (data?.reviewQueue ?? []).some(item => item.refType === refType && item.refId === refId);
}

export function reviewSourceUrl(item, resources = []) {
  if (item.refType === 'note') return subjectUrl(item.subjectId, 'notes');
  if ((item.refType === 'file' || item.refType === 'link') && item.refId) {
    const resource = resources.find(entry => entry.id === item.refId);
    if (resource) return materialUrl(resource, resource.type === 'file');
    return subjectUrl(item.subjectId, 'materials');
  }
  return subjectUrl(item.subjectId);
}

function stageLadder(stage) {
  const pips = reviewIntervals.map((days, index) =>
    '<span class="review-pip' + (index <= stage ? ' is-filled' : '') + '" title="Stage ' + index + ' (+' + days + 'd)"></span>'
  ).join('');
  return '<span class="review-stage" title="Stage ' + stage + ' of ' + maxReviewStage + ' (+' + intervalForStage(stage) + 'd interval)">' +
    '<span class="review-pips" aria-hidden="true">' + pips + '</span>' +
    '<span>Stage ' + stage + '</span></span>';
}

function dueBadge(nextReviewDate, today) {
  const diff = daysBetween(today, nextReviewDate);
  if (diff < 0) {
    const late = Math.abs(diff);
    return '<span class="badge priority-high">' + late + (late === 1 ? ' day overdue' : ' days overdue') + '</span>';
  }
  if (diff === 0) return '<span class="badge priority-medium">Due today</span>';
  if (diff === 1) return '<span class="badge">Tomorrow</span>';
  return '<span class="badge">In ' + diff + ' days · ' + html(formatDay(nextReviewDate)) + '</span>';
}

function reviewCard(item, subjects, resources, today, isDue) {
  const subject = subjects.get(item.subjectId);
  const href = reviewSourceUrl(item, resources);
  const [typeLabel, typeIcon] = sourceLabels[item.refType] ?? sourceLabels.custom;
  const nextGoodStage = Math.min(item.stage + 1, maxReviewStage);
  const nextGoodDays = intervalForStage(nextGoodStage);
  const historyCount = item.history?.length ?? 0;

  return '<li class="review-card' + (isDue ? ' is-due' : '') + '">' +
    '<div class="review-card-main">' +
      (subject ? subjectMark(subject, 'small-mark') : '') +
      '<div class="review-card-copy">' +
        '<div class="review-card-title-row">' +
          '<a class="review-source-link" href="' + html(href) + '">' + html(item.title) + icon('arrow-up-right') + '</a>' +
          dueBadge(item.nextReviewDate, today) +
        '</div>' +
        '<div class="review-card-meta">' +
          (subject ? '<a class="review-subject-link" href="' + subjectUrl(subject.id) + '">' + html(subject.name) + '</a>' : '<span>Subject</span>') +
          '<span class="review-type-pill">' + icon(typeIcon) + '<span>' + typeLabel + '</span></span>' +
          stageLadder(item.stage) +
          (historyCount ? '<span class="study-muted">' + historyCount + (historyCount === 1 ? ' review' : ' reviews') + '</span>' : '') +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="review-card-actions">' +
      (isDue
        ? '<button type="button" class="button primary" data-action="review-grade-good" data-id="' + html(item.id) + '">' +
            icon('check') + '<span>Remembered (+' + nextGoodDays + 'd)</span></button>' +
          '<button type="button" class="button" data-action="review-grade-again" data-id="' + html(item.id) + '">' +
            icon('rotate-ccw') + '<span>Review Again (+1d)</span></button>'
        : '') +
      iconAction('Remove from queue', 'delete-review-item', 'trash-2', item.id) +
    '</div>' +
  '</li>';
}

export function reviewPage(data) {
  const today = studyDate();
  const items = data.reviewQueue ?? [];
  const { due, upcoming } = splitReviewQueue(items, today);
  const subjects = new Map(data.subjects.map(item => [item.id, item]));
  const mastered = items.filter(item => item.stage >= maxReviewStage).length;
  const weekRange = isoWeekRange(isoWeekKey(today));
  const reviewedThisWeek = items.reduce((sum, item) =>
    sum + (item.history ?? []).filter(entry => entry.date >= weekRange.startDate && entry.date <= weekRange.endDate).length, 0);

  const summary = '<div class="study-summary" aria-label="Review queue summary">' + [
    ['clock', due.length ? 'peach' : 'sage', 'Due today / overdue', String(due.length)],
    ['calendar-days', 'sky', 'Upcoming reviews', String(upcoming.length)],
    ['brain', 'lavender', 'Reviews this week', String(reviewedThisWeek)],
    ['circle-check', 'sage', 'Stage 4 (30d interval)', String(mastered)],
  ].map(([glyph, tone, label, value]) =>
    '<div class="study-panel study-summary-card"><span class="metric-icon tone-' + tone + '">' + icon(glyph) +
    '</span><div><p>' + label + '</p><strong>' + value + '</strong></div></div>'
  ).join('') + '</div>';

  const ladderInfo = '<div class="review-ladder-banner">' + icon('sparkles') +
    '<span>Spaced repetition ladder: <strong>Stage 0 (+1d)</strong> → <strong>Stage 1 (+3d)</strong> → <strong>Stage 2 (+7d)</strong> → <strong>Stage 3 (+14d)</strong> → <strong>Stage 4 (+30d)</strong></span></div>';

  const dueSection = '<section class="detail-section" aria-labelledby="review-due-heading"><div class="section-heading">' +
    '<h2 id="review-due-heading">Due today &amp; overdue (' + due.length + ')</h2></div>' +
    (due.length
      ? '<ul class="review-list">' + due.map(item => reviewCard(item, subjects, data.resources, today, true)).join('') + '</ul>'
      : empty('circle-check', 'All caught up for today', 'Flag a Subject Note, Link, or File—or add a custom topic—to reinforce long-term retention.',
          data.subjects.length ? action('Add review topic', 'new-review-item', { glyph: 'plus', style: 'primary' }) : '')) +
    '</section>';

  const upcomingSection = '<section class="detail-section" aria-labelledby="review-upcoming-heading"><div class="section-heading">' +
    '<h2 id="review-upcoming-heading">Upcoming reviews (' + upcoming.length + ')</h2></div>' +
    (upcoming.length
      ? '<ul class="review-list">' + upcoming.map(item => reviewCard(item, subjects, data.resources, today, false)).join('') + '</ul>'
      : '<p class="study-muted">Items you advance will appear here with their next scheduled review date.</p>') +
    '</section>';

  return '<div id="review-page">' + pageHeading('Review Queue', 'Reinforce notes, materials, and key topics with spaced repetition.', {
    art: '<span class="page-icon tone-lavender">' + icon('brain') + '</span>',
    controls: data.subjects.length ? action('Add review topic', 'new-review-item', { glyph: 'plus', style: 'primary' }) : '',
  }) + summary + ladderInfo + dueSection + upcomingSection + '</div>';
}

export function createReviewActions({ getData, mutate, notify, openSubjectForm }) {
  return {
    'new-review-item': subjectId => {
      const data = getData();
      if (!data.subjects.length) {
        notify('Create a subject first to add a review topic.', true);
        return openSubjectForm();
      }
      openEditor({
        title: 'Add review topic',
        submit: 'Add to queue',
        content: reviewItemForm(data.subjects, subjectId || data.subjects[0]?.id),
        onSubmit: form => {
          const fields = Object.fromEntries(form);
          return mutate(() => request('/review-queue', {
            method: 'POST',
            body: {
              title: fields.title,
              subjectId: fields.subjectId,
              refType: 'custom',
              nextReviewDate: fields.nextReviewDate || studyDate(),
            },
          }), 'Added to Review Queue.');
        },
      });
    },
    'queue-subject-note': subjectId => {
      const data = getData();
      const subject = data.subjects.find(item => item.id === subjectId);
      if (!subject) return;
      if (isQueuedSource(data, 'note', subject.id)) {
        location.hash = '#/review';
        return;
      }
      return mutate(() => request('/review-queue', {
        method: 'POST',
        body: {
          title: subject.name + ' · Subject notes',
          subjectId: subject.id,
          refType: 'note',
          refId: subject.id,
          nextReviewDate: studyDate(),
        },
      }), 'Subject notes added to Review Queue.');
    },
    'queue-material': resourceId => {
      const data = getData();
      const resource = data.resources.find(item => item.id === resourceId);
      if (!resource) return;
      if (isQueuedSource(data, resource.type, resource.id)) {
        location.hash = '#/review';
        return;
      }
      return mutate(() => request('/review-queue', {
        method: 'POST',
        body: {
          title: resource.title,
          subjectId: resource.subjectId,
          refType: resource.type,
          refId: resource.id,
          nextReviewDate: studyDate(),
        },
      }), 'Material added to Review Queue.');
    },
    'review-grade-good': id => mutate(
      () => request('/review-queue/' + id + '/grade', { method: 'POST', body: { result: 'good', date: studyDate() } }),
      undefined,
      updated => notify('Remembered! Advanced to Stage ' + updated.stage + ' · Next review ' + formatDay(updated.nextReviewDate) + '.'),
    ),
    'review-grade-again': id => mutate(
      () => request('/review-queue/' + id + '/grade', { method: 'POST', body: { result: 'again', date: studyDate() } }),
      'Reset to Stage 0 · Scheduled for tomorrow.',
    ),
    'delete-review-item': id => mutate(
      () => request('/review-queue/' + id, { method: 'DELETE' }),
      'Removed from Review Queue.',
    ),
  };
}
