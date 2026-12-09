import { request } from './api.js';
import { manualSessionForm, openEditor, studyTasks } from './forms.js';
import { getLocale, methodLabel, t, weekdayShort } from './i18n.js';
import { computeWeeklyReviewStats, isoWeekKey, shiftIsoWeek } from './retention.js';
import { dayMs, durationLabel, studyDate } from './study.js';
import { computeWorkspaceXP } from './theme-xp-model.js';
import { action, colors, html, icon, option, subjectMark, subjectUrl } from './ui.js';
import { pageHeading, studyGoalRings } from './views.js';

const dateIndex = date => Date.parse(date) / dayMs;
const dateKey = day => new Date(day * dayMs).toISOString().slice(0, 10);
const fmtExact = ms => new Intl.DateTimeFormat(getLocale(), { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(ms);
const fmtShort = ms => new Intl.DateTimeFormat(getLocale(), { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(ms);
const fmtMonth = ms => new Intl.DateTimeFormat(getLocale(), { timeZone: 'UTC', month: 'short' }).format(ms);
const fmtSavedTime = ms => new Intl.DateTimeFormat(getLocale(), { hour: 'numeric', minute: '2-digit' }).format(ms);

function dateLabel(date, formatter = fmtExact) {
  return formatter(dateIndex(date) * dayMs);
}

export function firstStudyDay(today, months) {
  const boundary = new Date(dateIndex(today) * dayMs);
  const day = boundary.getUTCDate();
  boundary.setUTCDate(1);
  boundary.setUTCMonth(boundary.getUTCMonth() - months + 1, 0);
  boundary.setUTCDate(Math.min(day, boundary.getUTCDate()));
  return +boundary / dayMs + 1;
}

function totalsByDay(sessions) {
  const result = new Map();
  for (const session of sessions) {
    const day = result.get(session.date) ?? { minutes: 0, subjects: new Map() };
    day.minutes += session.durationMinutes;
    day.subjects.set(session.subjectId, (day.subjects.get(session.subjectId) ?? 0) + session.durationMinutes);
    result.set(session.date, day);
  }
  return result;
}

export function studyStreaks(daily, today) {
  const indices = [...daily.keys()].sort().map(dateIndex);
  let longest = 0;
  let streak = 0;
  let previous = -Infinity;
  for (const day of indices) {
    streak = day === previous + 1 ? streak + 1 : 1;
    longest = Math.max(longest, streak);
    previous = day;
  }
  return { longest, current: previous >= dateIndex(today) - 1 ? streak : 0 };
}

function summaryCards(total, todayMinutes, { current, longest }) {
  const days = count => count === 1 ? t('analytics.dayUnitOne') : t('analytics.daysUnit', { count });
  const cards = [
    ['clock', 'sage', t('analytics.totalStudied'), durationLabel(total)],
    ['flame', 'peach', t('analytics.currentStreak'), days(current)],
    ['chart-no-axes-column', 'lavender', t('analytics.bestStreak'), days(longest)],
    ['calendar-days', 'sky', t('dashboard.todayLabel'), durationLabel(todayMinutes)],
  ];
  return '<div class="study-summary" aria-label="' + html(t('analytics.title')) + '">' + cards.map(([glyph, tone, label, value]) =>
    '<div class="study-panel study-summary-card"><span class="metric-icon tone-' + tone + '">' + icon(glyph) +
    '</span><div><p>' + html(label) + '</p><strong>' + html(value) + '</strong></div></div>').join('') + '</div>';
}

function level(minutes) {
  if (minutes === 0) return 0;
  if (minutes < 30) return 1;
  if (minutes < 60) return 2;
  if (minutes < 120) return 3;
  return 4;
}

function heatmap(daily, subjects, today, start, range, selected) {
  const last = dateIndex(today);
  const startDate = new Date(start * dayMs);
  const offset = (startDate.getUTCDay() + 6) % 7;
  const first = start - offset;
  const weeks = Math.ceil((last - first + 1) / 7);
  const months = [];
  const days = [];
  let previousMonth = -1;
  let previousLabelWeek = -1;
  for (let week = 0; week < weeks; week++) {
    for (let row = 0; row < 7; row++) {
      const day = first + week * 7 + row;
      if (day < start || day > last) {
        days.push('<span class="study-day-blank"></span>');
        continue;
      }
      const date = dateKey(day);
      const month = new Date(day * dayMs).getUTCMonth();
      if (month !== previousMonth && week !== previousLabelWeek) {
        months.push('<span style="grid-column:' + (week + 1) + '">' + html(fmtMonth(day * dayMs)) + '</span>');
        previousMonth = month;
        previousLabelWeek = week;
      }
      const entry = daily.get(date);
      const minutes = entry?.minutes ?? 0;
      const breakdown = [...(entry?.subjects || [])].sort((a, b) => b[1] - a[1]).map(([id, value]) =>
        (subjects.get(id)?.name || t('analytics.deletedSubject')) + ' · ' + durationLabel(value));
      const summaryLine = minutes
        ? t('analytics.heatmapTooltip', { date: dateLabel(date), duration: durationLabel(minutes) })
        : t('analytics.heatmapNoStudy', { date: dateLabel(date) });
      const label = [summaryLine, ...breakdown].join('\n');
      days.push('<button type="button" class="study-day level-' + level(minutes) + '" data-action="analytics-day" data-id="' +
        date + '" data-day-index="' + day + '" data-tip="' + html(label) + '" aria-label="' + html(label.replaceAll('\n', ', ')) +
        '" aria-pressed="' + (selected === date) + '"' + (date === today ? ' aria-current="date"' : '') +
        ' tabindex="' + (date === (selected || today) ? 0 : -1) + '"></button>');
    }
  }
  const legend = [durationLabel(0), '1–29', '30–59', '60–119', '120+'];
  return '<section class="study-panel study-heatmap" aria-labelledby="study-heatmap-heading"><div class="study-panel-heading">' +
    '<h2 id="study-heatmap-heading">' + html(t('analytics.heatmapTitle')) + '</h2><div class="filter-select"><select id="analytics-range" aria-label="' + html(t('analytics.heatmapTitle')) + '">' +
    [3, 6, 12].map(m => option(String(m), m + 'm', String(range))).join('') +
    '</select></div></div><div id="study-calendar" class="study-calendar" data-range="' + range + '">' +
    '<div class="study-calendar-labels" aria-hidden="true"><span>' + html(weekdayShort(1)) + '</span><span>' + html(weekdayShort(3)) + '</span><span>' + html(weekdayShort(5)) + '</span></div>' +
    '<div class="study-calendar-plot" style="--weeks:' + weeks + '"><div class="study-months" aria-hidden="true">' +
    months.join('') + '</div><div class="study-days">' + days.join('') + '</div></div></div>' +
    '<div class="study-heatmap-footer"><p></p><div class="study-legend" aria-label="' + html(t('analytics.heatmapTitle')) + '">' +
    '<span>' + html(t('analytics.heatmapLess')) + '</span>' + legend.map((label, index) => '<i class="level-' + index + '" title="' + html(label) + '"></i>').join('') +
    '<span>' + html(t('analytics.heatmapMore')) + '</span></div></div></section>';
}

function distribution(sessions, subjects, range) {
  const totals = new Map();
  for (const item of sessions) totals.set(item.subjectId, (totals.get(item.subjectId) ?? 0) + item.durationMinutes);
  const sorted = [...totals].sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((sum, [, minutes]) => sum + minutes, 0);
  return '<section class="study-panel" aria-labelledby="study-subject-heading"><div class="study-panel-heading"><div>' +
    '<h2 id="study-subject-heading">' + html(t('analytics.subjectDistribution')) + '</h2><p class="study-muted">' + range + 'm</p></div></div>' +
    (sorted.length ? '<ul class="study-subject-bars">' + sorted.map(([id, minutes]) => {
      const subject = subjects.get(id);
      const name = subject?.name || t('analytics.deletedSubject');
      const color = Object.hasOwn(colors, subject?.color) ? subject.color : 'gray';
      return '<li class="tone-' + color + '"><div>' + (subject ? subjectMark(subject, 'tiny-mark') : '') +
        '<strong>' + html(name) + '</strong><span>' + html(durationLabel(minutes)) + '</span></div>' +
        '<progress value="' + minutes + '" max="' + total + '" aria-label="' + html(name) + '"></progress></li>';
    }).join('') + '</ul>' : '<p class="study-muted">' + html(t('analytics.noSessions')) + '</p>') + '</section>';
}

function focusRatingBadge(rating) {
  if (!Number.isSafeInteger(rating) || rating < 1 || rating > 5) return '';
  const tone = rating >= 4 ? 'rating-high' : rating === 3 ? 'rating-mid' : 'rating-low';
  return '<span class="badge session-rating ' + tone + '" title="' + rating + '/5" aria-label="' + rating + '/5">' +
    icon('star') + '<span>' + rating + '/5</span></span>';
}

function sessionLog(sessions, subjects, tasks, selected) {
  const heading = selected ? dateLabel(selected) : t('analytics.recentSessions');
  const sorted = sessions.filter(record => !selected || record.date === selected).sort((a, b) =>
    b.date.localeCompare(a.date) || b.timestamp.localeCompare(a.timestamp));
  const visible = selected ? sorted : sorted.slice(0, 12);
  return '<section class="study-panel" aria-labelledby="study-log-heading"><div class="study-panel-heading"><h2 id="study-log-heading">' +
    html(heading) + '</h2>' + (selected ? action(t('common.clear'), 'analytics-clear-day') : '') + '</div>' +
    (visible.length ? '<ul class="study-session-list">' + visible.map(record => {
      const subject = subjects.get(record.subjectId);
      const task = record.taskId && tasks.get(record.taskId);
      const summary = typeof record.summary === 'string' ? record.summary.trim() : '';
      return '<li>' + (subject ? subjectMark(subject, 'small-mark') : '') + '<div class="session-log-copy"><strong>' + html(subject?.name || t('analytics.deletedSubject')) +
        '</strong><p>' + [task?.title || (record.taskId ? t('analytics.deletedTask') : ''), methodLabel(record.method || 'manual'),
          selected ? '' : dateLabel(record.date, fmtShort)]
          .filter(Boolean).map(html).join(' · ') + '</p>' +
        (summary ? '<p class="session-summary">' + html(summary) + '</p>' : '') +
        '</div><div class="session-log-badges">' + focusRatingBadge(record.focusRating) +
        '<span class="badge">' + html(durationLabel(record.durationMinutes)) + '</span></div></li>';
    }).join('') + '</ul>' : '<p class="study-muted">' + html(t('analytics.noSessions')) +
    '</p>') + '</section>';
}

function formatSavedTime(iso) {
  if (!iso) return t('notes.saved');
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return t('notes.saved');
  return t('notes.saved') + ' · ' + fmtSavedTime(parsed);
}

function weeklyDeltaBadge(deltaMinutes, deltaPercent, prevMinutes) {
  if (prevMinutes === 0 && deltaMinutes === 0) return '<span class="badge">0</span>';
  if (prevMinutes === 0 && deltaMinutes > 0) return '<span class="badge weekly-delta-up">+' + html(durationLabel(deltaMinutes)) + '</span>';
  if (deltaMinutes === 0) return '<span class="badge">' + html(durationLabel(0)) + '</span>';
  const sign = deltaMinutes > 0 ? '+' : '−';
  const pct = deltaPercent !== null ? ' (' + (deltaPercent > 0 ? '+' : '') + deltaPercent + '%)' : '';
  const cls = deltaMinutes > 0 ? 'weekly-delta-up' : 'weekly-delta-down';
  return '<span class="badge ' + cls + '">' + sign + html(durationLabel(Math.abs(deltaMinutes))) + pct + '</span>';
}

function weeklyReviewPanel(data, weekKey, currentWeekKey) {
  const stats = computeWeeklyReviewStats(data, weekKey);
  const entry = (data.weeklyReviews ?? []).find(item => item.weekKey === stats.range.weekKey) ??
    { weekKey: stats.range.weekKey, wins: '', blockers: '', nextWeekFocus: '', updatedAt: null };
  const isCurrent = stats.range.weekKey === currentWeekKey;
  const prevKey = shiftIsoWeek(currentWeekKey, -1);
  const nextKey = shiftIsoWeek(currentWeekKey, 1);
  const relativeName = isCurrent ? t('analytics.thisWeek')
    : stats.range.weekKey === prevKey ? t('analytics.prevWeek')
      : stats.range.weekKey === nextKey ? t('analytics.nextWeek')
        : stats.range.weekKey;

  const switcher = '<section class="study-panel weekly-switcher" aria-label="' + html(t('analytics.weeklyReviewTitle')) + '">' +
    '<button type="button" class="button" data-action="weekly-prev">' + icon('chevron-left') + '<span>' + html(t('analytics.prevWeek')) + '</span></button>' +
    '<div class="weekly-switcher-center">' +
      '<div class="weekly-switcher-title"><strong>' + html(relativeName) + '</strong><span class="badge">' + html(stats.range.weekKey) + '</span></div>' +
      '<p class="study-muted">' + html(stats.range.label) + '</p>' +
      (isCurrent ? '' : '<button type="button" class="text-link weekly-jump-today" data-action="weekly-current">' + html(t('analytics.thisWeek')) + '</button>') +
    '</div>' +
    '<button type="button" class="button" data-action="weekly-next"><span>' + html(t('analytics.nextWeek')) + '</span>' + icon('chevron-right') + '</button>' +
  '</section>';

  const metrics = '<div class="weekly-metrics-grid" aria-label="' + html(t('analytics.weeklyReviewTitle')) + '">' +
    '<div class="study-panel weekly-metric-card">' +
      '<div class="weekly-metric-head"><span class="metric-icon tone-sage">' + icon('clock') + '</span><span>' + html(t('analytics.weekHours')) + '</span></div>' +
      '<strong class="weekly-metric-value">' + html(durationLabel(stats.totalMinutes)) + '</strong>' +
      '<div class="weekly-metric-foot">' + weeklyDeltaBadge(stats.deltaMinutes, stats.deltaPercent, stats.prevMinutes) + '</div>' +
    '</div>' +
    '<div class="study-panel weekly-metric-card">' +
      '<div class="weekly-metric-head"><span class="metric-icon tone-lavender">' + icon('circle-check') + '</span><span>' + html(t('analytics.weekTasksDone')) + '</span></div>' +
      '<strong class="weekly-metric-value">' + stats.completionRate + '%</strong>' +
      '<div class="weekly-metric-foot"><span class="study-muted">' + stats.completedCount + ' / ' + stats.createdCount + '</span></div>' +
    '</div>' +
    '<div class="study-panel weekly-metric-card">' +
      '<div class="weekly-metric-head"><span class="metric-icon tone-peach">' + icon('star') + '</span><span>' + html(t('analytics.weekAvgFocus')) + '</span></div>' +
      '<strong class="weekly-metric-value">' + (stats.avgFocusRating !== null ? stats.avgFocusRating + ' / 5' : '—') + '</strong>' +
      '<div class="weekly-metric-foot"><span class="study-muted">' + (stats.ratedCount ? stats.ratedCount + ' ★' : '—') + '</span></div>' +
    '</div>' +
    '<div class="study-panel weekly-metric-card">' +
      '<div class="weekly-metric-head"><span class="metric-icon tone-sky">' + icon('book-open') + '</span><span>' + html(t('common.subject')) + '</span></div>' +
      (stats.mostStudied
        ? '<div class="weekly-top-subject">' + subjectMark(stats.mostStudied.subject, 'small-mark') +
          '<strong>' + html(stats.mostStudied.subject.name) + '</strong></div>' +
          '<div class="weekly-metric-foot"><span class="badge">' + html(durationLabel(stats.mostStudied.minutes)) + '</span></div>'
        : '<strong class="weekly-metric-value">—</strong><div class="weekly-metric-foot"><span class="study-muted">' + html(t('analytics.noSessions')) + '</span></div>') +
    '</div>' +
  '</div>';

  const studiedSubjects = stats.subjectBreakdown.filter(row => row.minutes > 0);
  const subjectBalance = '<div class="weekly-balance-grid">' +
    '<section class="study-panel" aria-labelledby="weekly-subjects-heading"><div class="study-panel-heading">' +
      '<div><h2 id="weekly-subjects-heading">' + html(t('analytics.subjectDistribution')) + '</h2><p class="study-muted">' + stats.sessionCount + '</p></div></div>' +
      (studiedSubjects.length
        ? '<ul class="study-subject-bars">' + studiedSubjects.map(({ subject, minutes }) => {
            const color = Object.hasOwn(colors, subject.color) ? subject.color : 'gray';
            return '<li class="tone-' + color + '"><div>' + subjectMark(subject, 'tiny-mark') +
              '<strong>' + html(subject.name) + '</strong><span>' + html(durationLabel(minutes)) + '</span></div>' +
              '<progress value="' + minutes + '" max="' + Math.max(1, stats.totalMinutes) + '" aria-label="' + html(subject.name) + '"></progress></li>';
          }).join('') + '</ul>'
        : '<p class="study-muted">' + html(t('analytics.noSessions')) + '</p>') +
    '</section>' +
    '<section class="study-panel" aria-labelledby="weekly-neglected-heading"><div class="study-panel-heading">' +
      '<div><h2 id="weekly-neglected-heading">' + html(t('analytics.neglectedSubjects')) + '</h2></div></div>' +
      (stats.neglectedSubjects.length
        ? '<ul class="weekly-neglected-list">' + stats.neglectedSubjects.map(subject =>
            '<li><a class="weekly-neglected-pill" href="' + subjectUrl(subject.id) + '">' +
              subjectMark(subject, 'tiny-mark') + '<span>' + html(subject.name) + '</span>' +
              icon('arrow-up-right') + '</a></li>'
          ).join('') + '</ul>'
        : '<div class="weekly-balanced-note">' + icon('circle-check') + '<span>' + html(t('common.done')) + '</span></div>') +
    '</section>' +
  '</div>';

  const reflection = '<section class="study-panel weekly-reflection-panel" aria-labelledby="weekly-reflection-heading">' +
    '<div class="study-panel-heading">' +
      '<div><h2 id="weekly-reflection-heading">' + html(t('analytics.weeklyReviewTitle')) + '</h2><p class="study-muted">' + html(stats.range.label) + '</p></div>' +
      '<span id="weekly-save-status" class="badge weekly-save-status" role="status" aria-live="polite">' + html(formatSavedTime(entry.updatedAt)) + '</span>' +
    '</div>' +
    '<form id="weekly-review-form" class="weekly-reflection-form" data-week-key="' + html(stats.range.weekKey) + '">' +
      '<div class="weekly-reflection-field">' +
        '<label for="weekly-wins">' + icon('sparkles') + '<span>' + html(t('analytics.winsLabel')) + '</span></label>' +
        '<textarea id="weekly-wins" name="wins" rows="3" maxlength="10000" placeholder="' + html(t('analytics.winsPlaceholder')) + '">' + html(entry.wins) + '</textarea>' +
      '</div>' +
      '<div class="weekly-reflection-field">' +
        '<label for="weekly-blockers">' + icon('circle-alert') + '<span>' + html(t('analytics.blockersLabel')) + '</span></label>' +
        '<textarea id="weekly-blockers" name="blockers" rows="3" maxlength="10000" placeholder="' + html(t('analytics.blockersPlaceholder')) + '">' + html(entry.blockers) + '</textarea>' +
      '</div>' +
      '<div class="weekly-reflection-field">' +
        '<label for="weekly-next-focus">' + icon('arrow-right') + '<span>' + html(t('analytics.nextFocusLabel')) + '</span></label>' +
        '<textarea id="weekly-next-focus" name="nextWeekFocus" rows="3" maxlength="10000" placeholder="' + html(t('analytics.nextFocusPlaceholder')) + '">' + html(entry.nextWeekFocus) + '</textarea>' +
      '</div>' +
    '</form>' +
  '</section>';

  return switcher + metrics + subjectBalance + reflection;
}

function workspaceXpSection(data) {
  const ws = computeWorkspaceXP(data);
  const subjectRows = ws.bySubject.length
    ? '<ul class="xp-subject-grid">' + ws.bySubject.map(entry => {
        const tone = Object.hasOwn(colors, entry.subject.color) ? entry.subject.color : 'gray';
        return '<li class="xp-subject-row tone-' + tone + '">' +
          '<div class="xp-subject-head">' +
            '<a href="' + subjectUrl(entry.subject.id) + '" class="xp-subject-link">' +
              subjectMark(entry.subject, 'small-mark') +
              '<strong>' + html(entry.subject.name) + '</strong>' +
            '</a>' +
            '<div class="xp-subject-badges">' +
              '<span class="xp-level-badge">' + icon('award') + '<span>' + html(t('subject.levelBadge', { level: entry.level })) + '</span></span>' +
              '<span class="xp-total-num">' + entry.totalXP.toLocaleString(getLocale()) + ' XP</span>' +
            '</div>' +
          '</div>' +
          '<div class="xp-progress-track" role="progressbar" aria-valuenow="' + entry.progressPercent +
            '" aria-valuemin="0" aria-valuemax="100" aria-label="' + html(t('subject.xpProgressAria', { level: entry.level, percent: entry.progressPercent })) + '">' +
            '<span style="width:' + entry.progressPercent + '%"></span>' +
          '</div>' +
          '<div class="xp-subject-foot">' +
            '<span>' + html(t('subject.xpToNext', { current: entry.xpIntoLevel, next: entry.xpForNextLevel, nextLevel: entry.level + 1 })) + '</span>' +
            '<span>' + html(t('subject.xpInlineWithSub', { minutes: entry.focusMinutes, tasks: entry.completedTasks, subtasks: entry.completedSubtasks })) + '</span>' +
          '</div>' +
        '</li>';
      }).join('') + '</ul>'
    : '<p class="study-muted">' + html(t('dashboard.noSubjectsDesc')) + '</p>';

  return '<section class="study-panel workspace-xp-panel" aria-labelledby="workspace-xp-heading">' +
    '<div class="workspace-xp-summary">' +
      '<div class="workspace-xp-hero">' +
        '<span class="workspace-level-emblem">' + icon('award') + '<strong>' + html(t('subject.levelBadge', { level: ws.level })) + '</strong></span>' +
        '<div class="workspace-xp-copy">' +
          '<div class="workspace-xp-title-row">' +
            '<h2 id="workspace-xp-heading">' + html(t('analytics.subjectXpTitle')) + '</h2>' +
            '<span class="badge">' + ws.totalXP.toLocaleString(getLocale()) + ' XP</span>' +
          '</div>' +
          '<div class="xp-bar-meta">' +
            '<span>' + html(t('subject.xpToNext', { current: ws.xpIntoLevel, next: ws.xpForNextLevel, nextLevel: ws.level + 1 })) + '</span>' +
            '<strong>' + ws.progressPercent + '%</strong>' +
          '</div>' +
          '<div class="xp-progress-track workspace-xp-track" role="progressbar" aria-valuenow="' + ws.progressPercent +
            '" aria-valuemin="0" aria-valuemax="100" aria-label="' + html(t('subject.xpProgressAria', { level: ws.level, percent: ws.progressPercent })) + '">' +
            '<span style="width:' + ws.progressPercent + '%"></span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="workspace-xp-sources">' +
        '<span><strong>' + ws.focusXP.toLocaleString(getLocale()) + ' XP</strong><small>' + html(durationLabel(ws.focusMinutes)) + ' (×2)</small></span>' +
        '<span><strong>' + ws.taskXP.toLocaleString(getLocale()) + ' XP</strong><small>' + ws.completedTasks + ' ' + html(t('subject.tabTasks').toLowerCase()) + ' (×25)</small></span>' +
        '<span><strong>' + ws.subtaskXP.toLocaleString(getLocale()) + ' XP</strong><small>' + ws.completedSubtasks + ' ' + html(t('subtasks.heading').toLowerCase()) + ' (×5)</small></span>' +
      '</div>' +
    '</div>' +
    subjectRows +
  '</section>';
}

export function createAnalytics({ main, getData, mutate, render, notify }) {
  let range = 12;
  let selected = '';
  let tab = 'overview';
  let weekKey = isoWeekKey();
  let editingGoals = false;
  let tip;
  let saveTimer;
  let saveChain = Promise.resolve();

  function hideTip() {
    if (tip) tip.hidden = true;
  }

  function showTip(cell) {
    if (!cell) return;
    tip = main.querySelector('#study-day-tooltip');
    if (!tip) return;
    tip.textContent = cell.dataset.tip;
    tip.hidden = false;
    const rect = cell.getBoundingClientRect();
    const x = Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, rect.left + rect.width / 2 - tip.offsetWidth / 2));
    const y = rect.top - tip.offsetHeight - 7;
    tip.style.left = x + 'px';
    tip.style.top = (y < 7 ? rect.bottom + 7 : y) + 'px';
  }

  function updateSaveStatus(text) {
    const status = main.querySelector('#weekly-save-status');
    if (status) status.textContent = text;
  }

  function persistWeeklyForm(form) {
    if (!form) return Promise.resolve();
    const targetWeek = form.dataset.weekKey;
    const payload = {
      wins: form.elements.wins.value,
      blockers: form.elements.blockers.value,
      nextWeekFocus: form.elements.nextWeekFocus.value,
    };
    updateSaveStatus(t('notes.saving'));
    const run = saveChain.then(async () => {
      try {
        const saved = await request('/weekly-reviews/' + encodeURIComponent(targetWeek), {
          method: 'PUT',
          body: payload,
        });
        const data = getData();
        if (data) {
          data.weeklyReviews ??= [];
          const existing = data.weeklyReviews.find(item => item.weekKey === targetWeek);
          if (existing) Object.assign(existing, saved);
          else data.weeklyReviews.push(saved);
        }
        const liveForm = main.querySelector('#weekly-review-form');
        if (liveForm && liveForm.dataset.weekKey === targetWeek &&
          liveForm.elements.wins.value === payload.wins &&
          liveForm.elements.blockers.value === payload.blockers &&
          liveForm.elements.nextWeekFocus.value === payload.nextWeekFocus) {
          delete liveForm.dataset.dirty;
          updateSaveStatus(formatSavedTime(saved.updatedAt));
        }
      } catch (error) {
        updateSaveStatus(t('app.tryAgain'));
        notify(error.message, true);
      }
    });
    saveChain = run.catch(() => {});
    return run;
  }

  function flushWeeklyReview() {
    clearTimeout(saveTimer);
    const form = main.querySelector('#weekly-review-form[data-dirty]');
    if (!form) return saveChain;
    return persistWeeklyForm(form);
  }

  main.addEventListener('pointerover', event => showTip(event.target.closest('.study-day')));
  main.addEventListener('pointerout', event => { if (event.target.matches('.study-day')) hideTip(); });
  main.addEventListener('focusin', event => showTip(event.target.closest('.study-day')));
  main.addEventListener('focusout', event => {
    if (event.target.matches('.study-day')) hideTip();
    const form = event.target.closest('#weekly-review-form');
    if (form && form.dataset.dirty && !form.contains(event.relatedTarget)) {
      void flushWeeklyReview();
    }
  });
  main.addEventListener('input', event => {
    const form = event.target.closest('#weekly-review-form');
    if (!form) return;
    form.dataset.dirty = 'true';
    updateSaveStatus(t('notes.unsaved'));
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { void persistWeeklyForm(form); }, 650);
  });
  main.addEventListener('scroll', hideTip, true);
  window.addEventListener('scroll', hideTip, { passive: true });
  main.addEventListener('keydown', event => {
    const cell = event.target.closest('.study-day');
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!cell || !step) return;
    event.preventDefault();
    const target = main.querySelector('[data-day-index="' + (Number(cell.dataset.dayIndex) + step) + '"]');
    if (!target) return;
    main.querySelector('.study-day[tabindex="0"]')?.setAttribute('tabindex', '-1');
    target.tabIndex = 0;
    target.focus();
  });

  function newSession() {
    const data = getData();
    if (!data.subjects.length) return notify(t('subject.createFirstTitle'), true);
    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    openEditor({
      title: t('analytics.logManual'), submit: t('common.save'), content: manualSessionForm(data, selected || studyDate()),
      onSubmit: form => {
        const fields = Object.fromEntries(form);
        const record = {
          ...fields, durationMinutes: Number(fields.durationMinutes), taskId: fields.taskId || null,
          id, method: 'manual', timestamp,
        };
        return mutate(() => request('/study-sessions', { method: 'POST', body: record }), t('analytics.manualLogged'));
      },
    });
  }

  return {
    flush: flushWeeklyReview,
    page(data) {
      const today = studyDate();
      const currentWeekKey = isoWeekKey(today);
      const start = firstStudyDay(today, range);
      if (selected && (dateIndex(selected) < start || selected > today)) selected = '';
      const sessions = data.studySessions.filter(item => item.date <= today);
      const daily = totalsByDay(sessions);
      const recent = sessions.filter(item => dateIndex(item.date) >= start);
      const subjects = new Map(data.subjects.map(item => [item.id, item]));
      const tasks = new Map(data.tasks.map(item => [item.id, item]));

      const tabs = '<nav class="tabs analytics-tabs" aria-label="' + html(t('analytics.title')) + '">' +
        '<button type="button" class="tab-button" data-action="analytics-tab" data-id="overview"' + (tab === 'overview' ? ' aria-current="page"' : '') + '>' +
          icon('chart-no-axes-column') + '<span>' + html(t('analytics.heatmapTitle')) + '</span></button>' +
        '<button type="button" class="tab-button" data-action="analytics-tab" data-id="weekly"' + (tab === 'weekly' ? ' aria-current="page"' : '') + '>' +
          icon('calendar-check') + '<span>' + html(t('analytics.weeklyReviewTitle')) + '</span></button>' +
      '</nav>';

      const body = tab === 'weekly'
        ? weeklyReviewPanel(data, weekKey, currentWeekKey)
        : studyGoalRings(data, { editing: editingGoals }) +
          workspaceXpSection(data) +
          summaryCards(sessions.reduce((sum, item) => sum + item.durationMinutes, 0), daily.get(today)?.minutes ?? 0,
            studyStreaks(daily, today)) +
          heatmap(daily, subjects, today, start, range, selected) +
          '<div class="study-analytics-grid">' + distribution(recent, subjects, range) + sessionLog(recent, subjects, tasks, selected) +
          '</div><div id="study-day-tooltip" role="tooltip" hidden></div>';

      return '<div id="study-analytics">' + pageHeading(t('analytics.title'), '', {
        art: '<span class="page-icon tone-lavender">' + icon('chart-no-axes-column') + '</span>',
        controls: action(t('analytics.logManual'), 'analytics-log-session', { glyph: 'plus', style: 'primary' }),
      }) + tabs + body + '</div>';
    },
    captureScroll() {
      const calendar = main.querySelector('#study-calendar');
      return calendar && { range: calendar.dataset.range, left: calendar.scrollLeft };
    },
    restoreScroll(previous) {
      const calendar = main.querySelector('#study-calendar');
      if (calendar) calendar.scrollLeft = previous?.range === calendar.dataset.range ? previous.left : calendar.scrollWidth;
    },
    change(target) {
      if (target.id === 'analytics-range') {
        range = Number(target.value);
        selected = '';
        render();
      }
      if (target.id === 'editor-study-subject') {
        const task = target.form.elements.taskId;
        task.innerHTML = studyTasks(getData().tasks, target.value, '');
        task.disabled = !target.value;
      }
    },
    actions: {
      'analytics-tab': async nextTab => {
        if (nextTab === tab) return;
        await flushWeeklyReview();
        tab = nextTab === 'weekly' ? 'weekly' : 'overview';
        editingGoals = false;
        render();
      },
      'weekly-prev': async () => {
        await flushWeeklyReview();
        weekKey = shiftIsoWeek(weekKey, -1);
        render();
      },
      'weekly-next': async () => {
        await flushWeeklyReview();
        weekKey = shiftIsoWeek(weekKey, 1);
        render();
      },
      'weekly-current': async () => {
        await flushWeeklyReview();
        weekKey = isoWeekKey();
        render();
      },
      'edit-study-goals': () => {
        editingGoals = true;
        render();
        main.querySelector('#inline-goal-daily')?.focus();
        main.querySelector('#inline-goal-daily')?.select();
      },
      'cancel-edit-goals': () => {
        editingGoals = false;
        render();
      },
      'analytics-day': date => { selected = selected === date ? '' : date; render(); },
      'analytics-clear-day': () => { selected = ''; render(); },
      'analytics-log-session': newSession,
    },
    closeGoalsEditor() {
      editingGoals = false;
    },
  };
}
