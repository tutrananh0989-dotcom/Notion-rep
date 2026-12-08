import { request } from './api.js';
import { manualSessionForm, openEditor, studyTasks } from './forms.js';
import { dayMs, durationLabel, methods, studyDate } from './study.js';
import { action, colors, html, icon, option, subjectMark } from './ui.js';
import { pageHeading } from './views.js';

const dateIndex = date => Date.parse(date) / dayMs;
const dateKey = day => new Date(day * dayMs).toISOString().slice(0, 10);
const exactDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const shortDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const monthFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short' });

function dateLabel(date, formatter = exactDate) {
  return formatter.format(dateIndex(date) * dayMs);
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
  const days = count => count + (count === 1 ? ' day' : ' days');
  const cards = [
    ['clock', 'sage', 'Total study hours', durationLabel(total)],
    ['flame', 'peach', 'Current daily streak', days(current)],
    ['chart-no-axes-column', 'lavender', 'Longest streak', days(longest)],
    ['calendar-days', 'sky', 'Today’s study time', durationLabel(todayMinutes)],
  ];
  return '<div class="study-summary" aria-label="All-time study summary">' + cards.map(([glyph, tone, label, value]) =>
    '<div class="study-panel study-summary-card"><span class="metric-icon tone-' + tone + '">' + icon(glyph) +
    '</span><div><p>' + label + '</p><strong>' + value + '</strong></div></div>').join('') + '</div>';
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
        months.push('<span style="grid-column:' + (week + 1) + '">' + monthFormat.format(day * dayMs) + '</span>');
        previousMonth = month;
        previousLabelWeek = week;
      }
      const entry = daily.get(date);
      const minutes = entry?.minutes ?? 0;
      const breakdown = [...(entry?.subjects || [])].sort((a, b) => b[1] - a[1]).map(([id, value]) =>
        (subjects.get(id)?.name || 'Deleted subject') + ' · ' + durationLabel(value));
      const label = [dateLabel(date), durationLabel(minutes) + ' studied', ...breakdown].join('\n');
      days.push('<button type="button" class="study-day level-' + level(minutes) + '" data-action="analytics-day" data-id="' +
        date + '" data-day-index="' + day + '" data-tip="' + html(label) + '" aria-label="' + html(label.replaceAll('\n', ', ')) +
        '" aria-pressed="' + (selected === date) + '"' + (date === today ? ' aria-current="date"' : '') +
        ' tabindex="' + (date === (selected || today) ? 0 : -1) + '"></button>');
    }
  }
  const legend = ['No study time', '1–29 minutes', '30–59 minutes', '60–119 minutes', '120 minutes or more'];
  return '<section class="study-panel study-heatmap" aria-labelledby="study-heatmap-heading"><div class="study-panel-heading">' +
    '<h2 id="study-heatmap-heading">Daily study heatmap</h2><div class="filter-select"><select id="analytics-range" aria-label="Heatmap date range">' +
    [3, 6, 12].map(months => option(String(months), 'Last ' + months + ' months', String(range))).join('') +
    '</select></div></div><div id="study-calendar" class="study-calendar" data-range="' + range + '">' +
    '<div class="study-calendar-labels" aria-hidden="true"><span>Mon</span><span>Wed</span><span>Fri</span></div>' +
    '<div class="study-calendar-plot" style="--weeks:' + weeks + '"><div class="study-months" aria-hidden="true">' +
    months.join('') + '</div><div class="study-days">' + days.join('') + '</div></div></div>' +
    '<div class="study-heatmap-footer"><p>Select a day to view its sessions.</p><div class="study-legend" aria-label="Study intensity from less to more">' +
    '<span>Less</span>' + legend.map((label, index) => '<i class="level-' + index + '" title="' + label + '"></i>').join('') +
    '<span>More</span></div></div></section>';
}

function distribution(sessions, subjects, range) {
  const totals = new Map();
  for (const item of sessions) totals.set(item.subjectId, (totals.get(item.subjectId) ?? 0) + item.durationMinutes);
  const sorted = [...totals].sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((sum, [, minutes]) => sum + minutes, 0);
  return '<section class="study-panel" aria-labelledby="study-subject-heading"><div class="study-panel-heading"><div>' +
    '<h2 id="study-subject-heading">Study time by subject</h2><p class="study-muted">Last ' + range + ' months</p></div></div>' +
    (sorted.length ? '<ul class="study-subject-bars">' + sorted.map(([id, minutes]) => {
      const subject = subjects.get(id);
      const name = subject?.name || 'Deleted subject';
      const color = Object.hasOwn(colors, subject?.color) ? subject.color : 'gray';
      return '<li class="tone-' + color + '"><div>' + (subject ? subjectMark(subject, 'tiny-mark') : '') +
        '<strong>' + html(name) + '</strong><span>' + durationLabel(minutes) + '</span></div>' +
        '<progress value="' + minutes + '" max="' + total + '" aria-label="' + html(name + ' share of study time') + '"></progress></li>';
    }).join('') + '</ul>' : '<p class="study-muted">Study time will appear here when you log a session.</p>') + '</section>';
}

function focusRatingBadge(rating) {
  if (!Number.isSafeInteger(rating) || rating < 1 || rating > 5) return '';
  const tone = rating >= 4 ? 'rating-high' : rating === 3 ? 'rating-mid' : 'rating-low';
  return '<span class="badge session-rating ' + tone + '" title="Focus quality: ' + rating + ' out of 5" aria-label="Focus quality ' + rating + ' out of 5">' +
    icon('star') + '<span>' + rating + '/5</span></span>';
}

function sessionLog(sessions, subjects, tasks, selected) {
  const heading = selected ? dateLabel(selected) : 'Recent sessions';
  const sorted = sessions.filter(record => !selected || record.date === selected).sort((a, b) =>
    b.date.localeCompare(a.date) || b.timestamp.localeCompare(a.timestamp));
  const visible = selected ? sorted : sorted.slice(0, 12);
  return '<section class="study-panel" aria-labelledby="study-log-heading"><div class="study-panel-heading"><h2 id="study-log-heading">' +
    html(heading) + '</h2>' + (selected ? action('Clear day', 'analytics-clear-day') : '') + '</div>' +
    (visible.length ? '<ul class="study-session-list">' + visible.map(record => {
      const subject = subjects.get(record.subjectId);
      const task = record.taskId && tasks.get(record.taskId);
      const summary = typeof record.summary === 'string' ? record.summary.trim() : '';
      return '<li>' + (subject ? subjectMark(subject, 'small-mark') : '') + '<div class="session-log-copy"><strong>' + html(subject?.name || 'Deleted subject') +
        '</strong><p>' + [task?.title || (record.taskId ? 'Deleted task' : ''), methods[record.method]?.label || 'Manual',
          selected ? '' : dateLabel(record.date, shortDate)]
          .filter(Boolean).map(html).join(' · ') + '</p>' +
        (summary ? '<p class="session-summary">' + html(summary) + '</p>' : '') +
        '</div><div class="session-log-badges">' + focusRatingBadge(record.focusRating) +
        '<span class="badge">' + durationLabel(record.durationMinutes) + '</span></div></li>';
    }).join('') + '</ul>' : '<p class="study-muted">' + (selected ? 'No study sessions on this day.' : 'No study sessions in this period.') +
    '</p>') + '</section>';
}

export function createAnalytics({ main, getData, mutate, render, notify }) {
  let range = 12;
  let selected = '';
  let tip;

  function hideTip() {
    if (tip) tip.hidden = true;
  }

  function showTip(cell) {
    if (!cell) return;
    tip = main.querySelector('#study-day-tooltip');
    tip.textContent = cell.dataset.tip;
    tip.hidden = false;
    const rect = cell.getBoundingClientRect();
    const x = Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, rect.left + rect.width / 2 - tip.offsetWidth / 2));
    const y = rect.top - tip.offsetHeight - 7;
    tip.style.left = x + 'px';
    tip.style.top = (y < 7 ? rect.bottom + 7 : y) + 'px';
  }

  main.addEventListener('pointerover', event => showTip(event.target.closest('.study-day')));
  main.addEventListener('pointerout', event => { if (event.target.matches('.study-day')) hideTip(); });
  main.addEventListener('focusin', event => showTip(event.target.closest('.study-day')));
  main.addEventListener('focusout', event => { if (event.target.matches('.study-day')) hideTip(); });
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
    if (!data.subjects.length) return notify('Create a subject before logging a study session.', true);
    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    openEditor({
      title: 'Log manual session', submit: 'Log session', content: manualSessionForm(data, selected || studyDate()),
      onSubmit: form => {
        const fields = Object.fromEntries(form);
        const record = {
          ...fields, durationMinutes: Number(fields.durationMinutes), taskId: fields.taskId || null,
          id, method: 'manual', timestamp,
        };
        return mutate(() => request('/study-sessions', { method: 'POST', body: record }), 'Study session logged.');
      },
    });
  }

  return {
    page(data) {
      const today = studyDate();
      const start = firstStudyDay(today, range);
      if (selected && (dateIndex(selected) < start || selected > today)) selected = '';
      const sessions = data.studySessions.filter(item => item.date <= today);
      const daily = totalsByDay(sessions);
      const recent = sessions.filter(item => dateIndex(item.date) >= start);
      const subjects = new Map(data.subjects.map(item => [item.id, item]));
      const tasks = new Map(data.tasks.map(item => [item.id, item]));
      return '<div id="study-analytics">' + pageHeading('Analytics & Heatmap', '', {
        art: '<span class="page-icon tone-lavender">' + icon('chart-no-axes-column') + '</span>',
        controls: action('Log manual session', 'analytics-log-session', { glyph: 'plus', style: 'primary' }),
      }) + summaryCards(sessions.reduce((sum, item) => sum + item.durationMinutes, 0), daily.get(today)?.minutes ?? 0,
        studyStreaks(daily, today)) + heatmap(daily, subjects, today, start, range, selected) +
        '<div class="study-analytics-grid">' + distribution(recent, subjects, range) + sessionLog(recent, subjects, tasks, selected) +
        '</div><div id="study-day-tooltip" role="tooltip" hidden></div></div>';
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
      'analytics-day': date => { selected = selected === date ? '' : date; render(); },
      'analytics-clear-day': () => { selected = ''; render(); },
      'analytics-log-session': newSession,
    },
  };
}
