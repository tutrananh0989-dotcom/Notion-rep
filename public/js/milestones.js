import { computeMilestoneStatus, sortMilestones } from './execution-model.js';
import { colorLabel, t } from './i18n.js';
import { addDays } from './planner.js';
import {
  action, colors, dateKey, formatDay, html, icon, iconAction, option, subjectMark, subjectUrl,
} from './ui.js';

function milestoneBadgeText(status) {
  if (status.state === 'today') return t('milestones.todayBadge');
  if (status.state === 'past') return t('milestones.passed', { days: Math.abs(status.daysLeft) });
  return t('milestones.daysLeft', { days: status.daysLeft });
}

export function milestonesWidget(data) {
  const today = dateKey();
  const all = sortMilestones(data.milestones ?? [], today);
  const pinned = all.slice(0, 3);
  const canAddDirect = all.length < 3;

  const headerActions = '<div class="milestones-header-actions">' +
    '<span class="milestones-slot-count">' + Math.min(all.length, 3) + '/3</span>' +
    (all.length > 0
      ? '<button type="button" class="button compact-btn" data-action="manage-milestones">' +
          icon('sliders-horizontal') + '<span>' + html(t('milestones.manage')) + (all.length > 3 ? ' (' + all.length + ')' : '') + '</span></button>'
      : '') +
    (canAddDirect
      ? '<button type="button" class="button primary compact-btn" data-action="new-milestone">' +
          icon('plus') + '<span>' + html(t('milestones.add')) + '</span></button>'
      : '') +
  '</div>';

  if (!pinned.length) {
    return '<section class="milestones-bar milestones-bar-empty study-panel" aria-label="' + html(t('milestones.heading')) + '">' +
      '<div class="milestones-empty-copy">' +
        '<span class="milestones-bar-icon tone-peach">' + icon('flag') + '</span>' +
        '<div><strong>' + html(t('milestones.heading')) + '</strong>' +
        '<p class="study-muted">' + html(t('milestones.empty')) + '</p></div>' +
      '</div>' +
      headerActions +
    '</section>';
  }

  const cards = pinned.map(milestone => {
    const status = computeMilestoneStatus(milestone, today, data.subjects, data.tasks);
    const tone = Object.hasOwn(colors, milestone.color) ? milestone.color : (status.subject?.color || 'sage');
    const progressSection = status.subject
      ? '<div class="milestone-subject-progress">' +
          '<div class="milestone-progress-head">' +
            '<a href="' + subjectUrl(status.subject.id) + '" class="milestone-subject-link">' +
              subjectMark(status.subject, 'tiny-mark') +
              '<span>' + html(status.subject.name) + '</span>' +
            '</a>' +
            '<strong class="milestone-progress-pct">' + status.progressPercent + '% <small>(' +
              status.completedTasks + '/' + status.totalTasks + ')</small></strong>' +
          '</div>' +
          '<div class="milestone-progress-track" role="progressbar" aria-valuenow="' + status.progressPercent +
            '" aria-valuemin="0" aria-valuemax="100" aria-label="' + status.progressPercent + '%">' +
            '<span style="width:' + status.progressPercent + '%"></span>' +
          '</div>' +
        '</div>'
      : '<div class="milestone-unlinked-meta"><span class="study-muted">' + icon('calendar-days') +
          html(formatDay(milestone.targetDate)) + '</span></div>';

    return '<article class="milestone-card tone-' + html(tone) + ' is-' + status.state + '">' +
      '<div class="milestone-card-top">' +
        '<div class="milestone-badges">' +
          '<span class="milestone-countdown countdown-' + status.state + '">' + html(milestoneBadgeText(status)) + '</span>' +
          '<time class="milestone-date" datetime="' + html(milestone.targetDate) + '">' + html(formatDay(milestone.targetDate)) + '</time>' +
        '</div>' +
        '<div class="milestone-card-tools">' +
          iconAction(t('milestones.editAction'), 'edit-milestone', 'pencil', milestone.id) +
          iconAction(t('milestones.deleteAction'), 'delete-milestone', 'trash-2', milestone.id) +
        '</div>' +
      '</div>' +
      '<h3 class="milestone-title">' + html(milestone.title) + '</h3>' +
      progressSection +
    '</article>';
  });

  if (pinned.length < 3) {
    cards.push('<button type="button" class="milestone-add-slot" data-action="new-milestone" aria-label="' + html(t('milestones.add')) + '">' +
      icon('plus') + '<span>' + html(t('milestones.add')) + ' (' + pinned.length + '/3)</span></button>');
  }

  return '<section class="milestones-bar" aria-labelledby="milestones-heading">' +
    '<div class="milestones-header">' +
      '<div class="milestones-title">' +
        '<span class="milestones-title-icon tone-peach">' + icon('flag') + '</span>' +
        '<h2 id="milestones-heading">' + html(t('milestones.heading')) + '</h2>' +
      '</div>' +
      headerActions +
    '</div>' +
    '<div class="milestones-grid">' + cards.join('') + '</div>' +
  '</section>';
}

export function milestoneForm(subjects, milestone = {}) {
  const defaultDate = milestone.targetDate || addDays(dateKey(), 14);
  const selectedColor = milestone.color ||
    (milestone.subjectId && subjects.find(s => s.id === milestone.subjectId)?.color) || 'sage';
  const palette = Object.keys(colors).map(color => {
    const label = colorLabel(color);
    return '<label class="color-choice"><input type="radio" name="color" value="' + color + '"' +
      (selectedColor === color ? ' checked' : '') + ' aria-label="' + html(label) +
      '"><span class="color-swatch tone-' + color + '" title="' + html(label) + '"></span></label>';
  }).join('');
  const subjectOptions = option('', t('milestones.noSubject'), milestone.subjectId ?? '') +
    subjects.map(item => '<option value="' + html(item.id) + '" data-color="' + html(item.color) + '"' +
      (milestone.subjectId === item.id ? ' selected' : '') + '>' + html(item.name) + '</option>').join('');

  return '<div class="field full-field"><label for="editor-milestone-title">' + html(t('milestones.titleLabel')) + '</label>' +
      '<input id="editor-milestone-title" name="title" value="' + html(milestone.title ?? '') +
      '" maxlength="160" required autofocus placeholder="' + html(t('milestones.titlePlaceholder')) + '"></div>' +
    '<div class="field"><label for="editor-milestone-date">' + html(t('milestones.targetDate')) + '</label>' +
      '<input id="editor-milestone-date" name="targetDate" type="date" value="' + html(defaultDate) + '" required></div>' +
    '<fieldset class="color-field"><legend>' + html(t('milestones.colorLabel')) + '</legend><div class="color-options">' + palette + '</div></fieldset>' +
    '<div class="field full-field"><label for="editor-milestone-subject">' + html(t('milestones.subjectOptional')) + '</label>' +
      '<select id="editor-milestone-subject" name="subjectId" data-milestone-subject>' + subjectOptions + '</select></div>';
}

export function milestonesManagerMarkup(data) {
  const today = dateKey();
  const list = sortMilestones(data.milestones ?? [], today);
  const rows = list.length
    ? '<ul class="milestone-manage-list">' + list.map((milestone, index) => {
        const status = computeMilestoneStatus(milestone, today, data.subjects, data.tasks);
        const isPinned = index < 3;
        return '<li class="milestone-manage-row">' +
          '<div class="milestone-manage-info">' +
            '<div class="milestone-manage-head">' +
              '<span class="milestone-countdown countdown-' + status.state + '">' + html(milestoneBadgeText(status)) + '</span>' +
              '<strong>' + html(milestone.title) + '</strong>' +
              (isPinned ? '<span class="badge pinned-badge">' + icon('pin') + '#' + (index + 1) + '</span>' : '') +
            '</div>' +
            '<small class="study-muted">' + html(formatDay(milestone.targetDate)) +
              (status.subject ? ' · ' + html(status.subject.name) + ' (' + status.progressPercent + '%)' : '') +
            '</small>' +
          '</div>' +
          '<div class="milestone-manage-actions">' +
            action(t('common.edit'), 'edit-milestone', { glyph: 'pencil', id: milestone.id, style: 'compact-btn' }) +
            iconAction(t('milestones.deleteAction'), 'delete-milestone', 'trash-2', milestone.id) +
          '</div>' +
        '</li>';
      }).join('') + '</ul>'
    : '<p class="study-muted">' + html(t('milestones.empty')) + '</p>';

  return '<div class="full-field">' +
    rows +
    '<div style="margin-top:14px;display:flex;justify-content:flex-end">' +
      action(t('milestones.newTitle'), 'new-milestone', { glyph: 'plus', style: 'primary compact-btn' }) +
    '</div>' +
  '</div>';
}
