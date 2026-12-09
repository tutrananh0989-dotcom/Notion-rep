import { request } from './api.js';
import { t } from './i18n.js';
import {
  clampTimeBlock, formatBlockRange, formatHourLabel, layoutTimeBlocks,
  nextAvailableSlot, scheduleEndHour, scheduleLastSlotHour, scheduleStartHour,
  unscheduledTasksForDay,
} from './execution-model.js';
import { addDays } from './planner.js';
import { durationLabel } from './study.js';
import {
  action, colors, dateKey, dueLabel, formatDay, html, icon, iconAction,
  option, priorityBadge, subjectMark,
} from './ui.js';

const TOTAL_HOURS = scheduleEndHour - scheduleStartHour; // 18 hours (06:00..24:00)
const SLOT_HEIGHT = 28; // px per 30m slot (56px per hour)

function currentNowPosition() {
  const now = new Date();
  const hour = now.getHours() + now.getMinutes() / 60;
  const timeText = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const visible = hour >= scheduleStartHour && hour <= scheduleEndHour;
  const pct = visible ? ((hour - scheduleStartHour) / TOTAL_HOURS) * 100 : 0;
  return { hour, timeText, visible, pct };
}

function slotOptionsMarkup(selectedHour) {
  const items = [];
  for (let h = scheduleStartHour; h <= scheduleLastSlotHour; h += 0.5) {
    items.push('<option value="' + h + '"' + (h === selectedHour ? ' selected' : '') + '>' +
      formatHourLabel(h) + '</option>');
  }
  return items.join('');
}

function unscheduledTaskCard(task, subjects, isPinned) {
  const subject = subjects.get(task.subjectId);
  const color = subject && Object.hasOwn(colors, subject.color) ? subject.color : 'gray';
  const defaultMinutes = task.estimatedMinutes && task.estimatedMinutes > 0 ? task.estimatedMinutes : 60;
  return '<article class="schedule-task-card tone-' + color + '" draggable="true" data-schedule-drag-task="' +
    html(task.id) + '" data-default-minutes="' + defaultMinutes + '">' +
    '<span class="schedule-task-grip" title="' + html(t('schedule.dragHint')) + '" aria-hidden="true">' + icon('grip-vertical') + '</span>' +
    '<div class="schedule-task-copy">' +
      '<div class="schedule-task-title-row">' +
        '<strong>' + html(task.title) + '</strong>' +
        (isPinned ? '<span class="badge pinned-badge">' + icon('pin') + 'Top 3</span>' : '') +
      '</div>' +
      '<div class="schedule-task-meta">' +
        (subject ? '<span class="badge roadmap-subject tone-' + color + '">' + subjectMark(subject, 'tiny-mark') +
          '<span>' + html(subject.name) + '</span></span>' : '') +
        priorityBadge(task.priority) +
        '<span class="schedule-task-duration">' + icon('clock') + html(durationLabel(defaultMinutes)) + '</span>' +
        (task.deadline ? '<span>' + icon('calendar-days') + html(dueLabel(task.deadline)) + '</span>' : '') +
      '</div>' +
    '</div>' +
    '<button type="button" class="icon-button schedule-quick-slot-btn" data-action="schedule-quick-add" data-id="' +
      html(task.id) + '" title="' + html(t('schedule.addToTimeline')) + '" aria-label="' + html(t('schedule.addToTimeline')) + '">' +
      icon('plus') + '</button>' +
  '</article>';
}

function renderTimeBlock(entry, subjects, tasksById) {
  const { block, col, totalCols, topPct, heightPct } = entry;
  const linkedTask = block.taskId ? tasksById.get(block.taskId) : null;
  const subjectId = block.subjectId || linkedTask?.subjectId || null;
  const subject = subjectId ? subjects.get(subjectId) : null;
  const color = subject && Object.hasOwn(colors, subject.color) ? subject.color : 'gray';
  const isDone = linkedTask?.status === 'Done';
  const isCompact = block.durationMinutes <= 35;
  const canShrink = block.durationMinutes > 30;
  const canExtend = block.startHour * 60 + block.durationMinutes + 30 <= scheduleEndHour * 60;
  const leftCalc = 'calc(' + ((col / totalCols) * 100).toFixed(3) + '% + 4px)';
  const widthCalc = 'calc(' + ((1 / totalCols) * 100).toFixed(3) + '% - 8px)';
  const focusHint = t('schedule.clickHint');

  return '<article class="schedule-block tone-' + color + (isCompact ? ' is-compact' : '') + (isDone ? ' is-done' : '') +
    '" draggable="true" data-timeblock-id="' + html(block.id) +
    '" data-task-id="' + html(block.taskId || '') +
    '" data-subject-id="' + html(subjectId || '') +
    '" data-start-hour="' + block.startHour +
    '" data-duration="' + block.durationMinutes +
    '" style="top:' + topPct.toFixed(3) + '%;height:' + heightPct.toFixed(3) + '%;left:' + leftCalc + ';width:' + widthCalc + ';">' +
    '<div class="schedule-block-body" data-action="timeblock-focus" data-id="' + html(block.id) + '" title="' + html(focusHint) + '">' +
      '<div class="schedule-block-top">' +
        '<span class="schedule-block-time">' + html(formatBlockRange(block.startHour, block.durationMinutes)) +
          ' · ' + html(durationLabel(block.durationMinutes)) + '</span>' +
        '<span class="schedule-focus-pill">' + icon('play') + '<span>' + html(t('focus.phaseFocus')) + '</span></span>' +
      '</div>' +
      '<div class="schedule-block-title-row">' +
        '<strong class="schedule-block-title' + (isDone ? ' completed-title' : '') + '">' + html(block.title) + '</strong>' +
        (subject ? '<span class="schedule-block-subject">' + html(subject.name) + '</span>' : '') +
      '</div>' +
    '</div>' +
    '<div class="schedule-block-controls" aria-label="' + html(t('schedule.removeBlock')) + '">' +
      '<button type="button" class="schedule-step-btn" data-action="timeblock-adjust" data-id="' + html(block.id) + ':-30"' +
        (canShrink ? '' : ' disabled') + ' title="-30m" aria-label="-30m">-30m</button>' +
      '<button type="button" class="schedule-step-btn" data-action="timeblock-adjust" data-id="' + html(block.id) + ':30"' +
        (canExtend ? '' : ' disabled') + ' title="+30m" aria-label="+30m">+30m</button>' +
      '<button type="button" class="schedule-delete-btn" data-action="timeblock-delete" data-id="' + html(block.id) +
        '" title="' + html(t('schedule.removeBlock')) + '" aria-label="' + html(t('schedule.removeBlock')) + '">' + icon('x') + '</button>' +
    '</div>' +
    '<div class="schedule-resize-handle" data-resize-block="' + html(block.id) + '" title="' + html(t('schedule.resizeHint')) + '" aria-hidden="true"><span></span></div>' +
  '</article>';
}

export function scheduleView(data, uiState = {}) {
  const today = dateKey();
  const activeDate = uiState.scheduleDate || today;
  const isToday = activeDate === today;
  const plan = data.dailyPlans?.[activeDate] ?? { topThreeTaskIds: [], timeBlocks: [] };
  const blocks = plan.timeBlocks ?? [];
  const totalScheduledMinutes = blocks.reduce((sum, item) => sum + item.durationMinutes, 0);
  const subjects = new Map(data.subjects.map(item => [item.id, item]));
  const tasksById = new Map(data.tasks.map(item => [item.id, item]));
  const pinnedSet = new Set(plan.topThreeTaskIds ?? []);
  const { todayUnscheduled, otherUnscheduled } = unscheduledTasksForDay(data, activeDate);
  const nowPos = currentNowPosition();
  const defaultStart = nextAvailableSlot(blocks, 60, isToday ? nowPos.hour : 9);

  // Date navigation bar
  const blockCountText = blocks.length === 1 ? t('schedule.blockOne') : t('schedule.blockMany', { count: blocks.length });
  const dateHeader = '<div class="schedule-toolbar study-panel">' +
    '<div class="schedule-date-nav">' +
      iconAction(t('schedule.prevDay'), 'schedule-prev-day', 'chevron-left', addDays(activeDate, -1)) +
      '<div class="schedule-date-label">' +
        '<strong>' + (isToday ? html(t('common.today')) + ' · ' : '') + html(formatDay(activeDate)) + '</strong>' +
        '<span class="study-muted">' + html(blockCountText) + ' · ' +
          html(totalScheduledMinutes ? t('schedule.scheduledSummary', { duration: durationLabel(totalScheduledMinutes) }) : t('schedule.dragHint')) + '</span>' +
      '</div>' +
      iconAction(t('schedule.nextDay'), 'schedule-next-day', 'chevron-right', addDays(activeDate, 1)) +
      (!isToday ? action(t('schedule.jumpToday'), 'schedule-today', { style: 'compact-btn' }) : '') +
    '</div>' +
    '<div class="schedule-toolbar-hint">' +
      '<span>' + icon('timer') + html(t('schedule.clickHint')) + '</span>' +
    '</div>' +
  '</div>';

  // Left Column: Quick Custom Block Creator + Unscheduled Tasks
  const customBlockCreator = '<form id="schedule-custom-form" class="schedule-custom-form study-panel" data-schedule-date="' + html(activeDate) + '">' +
    '<div class="schedule-panel-head">' +
      '<h2>' + icon('plus') + '<span>' + html(t('schedule.quickCustomBlock')) + '</span></h2>' +
      '<span class="study-muted">' + html(t('schedule.quickCustomSubtitle')) + '</span>' +
    '</div>' +
    '<div class="schedule-custom-fields">' +
      '<input name="title" maxlength="160" required placeholder="' + html(t('schedule.blockTitlePlaceholder')) + '" aria-label="' + html(t('schedule.blockTitleAria')) + '">' +
      '<div class="schedule-custom-row">' +
        '<select name="subjectId" aria-label="' + html(t('schedule.optionalSubjectAria')) + '">' +
          option('', t('schedule.noSubject'), '') +
          data.subjects.map(sub => option(sub.id, sub.name, '')).join('') +
        '</select>' +
        '<select name="startHour" aria-label="' + html(t('schedule.startTimeAria')) + '">' + slotOptionsMarkup(defaultStart) + '</select>' +
        '<select name="durationMinutes" aria-label="' + html(t('schedule.durationAria')) + '">' +
          [30, 45, 60, 90, 120, 180].map(val => option(String(val), durationLabel(val), '60')).join('') +
        '</select>' +
      '</div>' +
      '<button type="submit" class="button primary compact-btn schedule-add-btn">' + icon('plus') + '<span>' + html(t('schedule.addBlock')) + '</span></button>' +
    '</div>' +
  '</form>';

  const todayTasksMarkup = todayUnscheduled.length
    ? '<div class="schedule-task-list">' + todayUnscheduled.map(task => unscheduledTaskCard(task, subjects, pinnedSet.has(task.id))).join('') + '</div>'
    : '<div class="today-empty-row">' + icon('circle-check') +
        '<span>' + html(t('schedule.allScheduledDesc')) + '</span></div>';

  const otherTasksMarkup = otherUnscheduled.length
    ? '<details class="schedule-other-details"' + (!todayUnscheduled.length ? ' open' : '') + '>' +
        '<summary>' + html(t('schedule.otherActiveTasks')) + ' <span class="today-group-count">' + otherUnscheduled.length + '</span></summary>' +
        '<div class="schedule-task-list">' + otherUnscheduled.map(task => unscheduledTaskCard(task, subjects, pinnedSet.has(task.id))).join('') + '</div>' +
      '</details>'
    : '';

  const leftColumn = '<div class="schedule-left-col">' +
    customBlockCreator +
    '<section class="schedule-unscheduled study-panel" aria-labelledby="unscheduled-heading">' +
      '<div class="schedule-panel-head">' +
        '<h2 id="unscheduled-heading">' + icon('list-todo') + '<span>' + html(t('schedule.unscheduledTasks')) + '</span> ' +
          '<span class="today-group-count">' + todayUnscheduled.length + '</span></h2>' +
        '<span class="study-muted">' + html(t('schedule.dragToSchedule')) + '</span>' +
      '</div>' +
      todayTasksMarkup +
      otherTasksMarkup +
    '</section>' +
  '</div>';

  // Right Column: Vertical Hourly Grid 06:00 to 23:00 (36 half-hour slots)
  const hourLabels = [];
  for (let h = scheduleStartHour; h < scheduleEndHour; h++) {
    hourLabels.push('<div class="schedule-hour-label" style="height:' + (SLOT_HEIGHT * 2) + 'px"><span>' + formatHourLabel(h) + '</span></div>');
  }

  const slots = [];
  for (let h = scheduleStartHour; h <= scheduleLastSlotHour; h += 0.5) {
    const isHalf = !Number.isInteger(h);
    slots.push('<div class="schedule-slot' + (isHalf ? ' is-half' : ' is-hour') +
      '" data-slot-hour="' + h + '" style="height:' + SLOT_HEIGHT + 'px">' +
      '<span class="schedule-slot-hint">' + formatHourLabel(h) + '</span></div>');
  }

  const nowLine = isToday
    ? '<div id="schedule-now-line" class="schedule-now-line"' + (nowPos.visible ? '' : ' hidden') +
        ' style="top:' + nowPos.pct.toFixed(3) + '%" aria-label="Current time ' + nowPos.timeText + '">' +
        '<span class="schedule-now-pill">' + nowPos.timeText + '</span>' +
        '<span class="schedule-now-rule"></span>' +
      '</div>'
    : '';

  const positionedBlocks = layoutTimeBlocks(blocks, scheduleStartHour, scheduleEndHour);
  const blocksMarkup = positionedBlocks.map(entry => renderTimeBlock(entry, subjects, tasksById)).join('');

  const rightColumn = '<section class="schedule-right-col study-panel" aria-label="' + html(t('schedule.timelineAria')) + '">' +
    '<div class="schedule-grid-scroll">' +
      '<div class="schedule-grid" style="--slot-height:' + SLOT_HEIGHT + 'px;--grid-height:' + (TOTAL_HOURS * SLOT_HEIGHT * 2) + 'px">' +
        '<div class="schedule-hours-rail" aria-hidden="true">' + hourLabels.join('') + '</div>' +
        '<div id="schedule-canvas" class="schedule-canvas" data-schedule-date="' + html(activeDate) + '">' +
          slots.join('') +
          '<div id="schedule-drop-preview" class="schedule-drop-preview" hidden></div>' +
          blocksMarkup +
          nowLine +
        '</div>' +
      '</div>' +
    '</div>' +
  '</section>';

  return dateHeader + '<div class="schedule-two-col">' + leftColumn + rightColumn + '</div>';
}

export function createScheduleController({ main, getData, uiState, mutate, notify, render, startTaskFocus, startSubjectFocus }) {
  let dragPayload = null;
  let resizeState = null;

  // Live current-time indicator updater (every 30s, zero re-render overhead)
  const nowTimer = setInterval(() => {
    const line = main.querySelector('#schedule-now-line');
    if (!line) return;
    const activeDate = uiState.scheduleDate || dateKey();
    if (activeDate !== dateKey()) {
      line.hidden = true;
      return;
    }
    const nowPos = currentNowPosition();
    line.hidden = !nowPos.visible;
    if (nowPos.visible) {
      line.style.top = nowPos.pct.toFixed(3) + '%';
      const pill = line.querySelector('.schedule-now-pill');
      if (pill && pill.textContent !== nowPos.timeText) pill.textContent = nowPos.timeText;
    }
  }, 30000);
  nowTimer.unref?.();

  function activeDate() {
    return main.querySelector('#schedule-canvas')?.dataset.scheduleDate || uiState.scheduleDate || dateKey();
  }

  function pointerToSlotHour(canvas, clientY, offsetHours = 0) {
    const rect = canvas.getBoundingClientRect();
    const relY = Math.max(0, Math.min(rect.height - 1, clientY - rect.top));
    const rawHour = scheduleStartHour + (relY / rect.height) * TOTAL_HOURS - offsetHours;
    return Math.max(scheduleStartHour, Math.min(scheduleLastSlotHour, Math.floor(rawHour * 2) / 2));
  }

  function updateDropPreview(canvas, startHour, durationMinutes) {
    const preview = canvas.querySelector('#schedule-drop-preview');
    if (!preview) return;
    const clamped = clampTimeBlock(startHour, durationMinutes);
    const topPct = ((clamped.startHour - scheduleStartHour) / TOTAL_HOURS) * 100;
    const heightPct = (clamped.durationMinutes / 60 / TOTAL_HOURS) * 100;
    preview.style.top = topPct.toFixed(3) + '%';
    preview.style.height = heightPct.toFixed(3) + '%';
    preview.textContent = formatBlockRange(clamped.startHour, clamped.durationMinutes) + ' (' + durationLabel(clamped.durationMinutes) + ')';
    preview.hidden = false;
  }

  function clearScheduleDrag() {
    main.querySelectorAll('.schedule-dragging').forEach(el => el.classList.remove('schedule-dragging'));
    const preview = main.querySelector('#schedule-drop-preview');
    if (preview) preview.hidden = true;
    dragPayload = null;
  }

  main.addEventListener('dragstart', event => {
    if (event.target.closest('.schedule-resize-handle, .schedule-block-controls')) {
      event.preventDefault();
      return;
    }
    const taskCard = event.target.closest('[data-schedule-drag-task]');
    if (taskCard) {
      const taskId = taskCard.dataset.scheduleDragTask;
      const durationMinutes = Number(taskCard.dataset.defaultMinutes) || 60;
      dragPayload = { kind: 'task', taskId, durationMinutes, offsetHours: 0 };
      event.dataTransfer.effectAllowed = 'copyMove';
      event.dataTransfer.setData('text/plain', taskId);
      taskCard.classList.add('schedule-dragging');
      return;
    }
    const blockEl = event.target.closest('[data-timeblock-id]');
    if (blockEl) {
      const blockId = blockEl.dataset.timeblockId;
      const durationMinutes = Number(blockEl.dataset.duration) || 60;
      const rect = blockEl.getBoundingClientRect();
      const grabRatio = rect.height > 0 ? Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) : 0;
      const offsetHours = Math.floor((grabRatio * (durationMinutes / 60)) * 2) / 2;
      dragPayload = { kind: 'block', blockId, durationMinutes, offsetHours };
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', blockId);
      blockEl.classList.add('schedule-dragging');
    }
  });

  main.addEventListener('dragover', event => {
    if (!dragPayload) return;
    const canvas = event.target.closest('#schedule-canvas');
    if (!canvas) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = dragPayload.kind === 'task' ? 'copy' : 'move';
    let targetHour = pointerToSlotHour(canvas, event.clientY, dragPayload.offsetHours);
    if (dragPayload.kind === 'block') {
      const maxStart = Math.max(scheduleStartHour, scheduleEndHour - dragPayload.durationMinutes / 60);
      targetHour = Math.min(targetHour, Math.floor(maxStart * 2) / 2);
    }
    updateDropPreview(canvas, targetHour, dragPayload.durationMinutes);
  });

  main.addEventListener('dragleave', event => {
    if (!dragPayload) return;
    const canvas = event.target.closest('#schedule-canvas');
    if (canvas && !canvas.contains(event.relatedTarget)) {
      const preview = canvas.querySelector('#schedule-drop-preview');
      if (preview) preview.hidden = true;
    }
  });

  main.addEventListener('drop', async event => {
    if (!dragPayload) return;
    const canvas = event.target.closest('#schedule-canvas');
    if (!canvas) {
      clearScheduleDrag();
      return;
    }
    event.preventDefault();
    const date = canvas.dataset.scheduleDate || activeDate();
    const payload = dragPayload;
    let rawHour = pointerToSlotHour(canvas, event.clientY, payload.offsetHours);
    if (payload.kind === 'block') {
      const maxStart = Math.max(scheduleStartHour, scheduleEndHour - payload.durationMinutes / 60);
      rawHour = Math.min(rawHour, Math.floor(maxStart * 2) / 2);
    }
    const { startHour, durationMinutes } = clampTimeBlock(rawHour, payload.durationMinutes);
    clearScheduleDrag();

    try {
      const data = getData();
      if (payload.kind === 'task') {
        const task = data.tasks.find(item => item.id === payload.taskId);
        if (!task) return;
        await mutate(() => request('/daily-plans/' + date + '/time-blocks', {
          method: 'POST',
          body: {
            taskId: task.id,
            title: task.title,
            subjectId: task.subjectId,
            startHour,
            durationMinutes,
          },
        }), 'Scheduled "' + task.title + '" at ' + formatHourLabel(startHour) + '.');
      } else if (payload.kind === 'block') {
        const existing = data.dailyPlans?.[date]?.timeBlocks?.find(b => b.id === payload.blockId);
        if (!existing || existing.startHour === startHour) return;
        await mutate(() => request('/daily-plans/' + date + '/time-blocks/' + payload.blockId, {
          method: 'PATCH',
          body: { startHour, durationMinutes },
        }), 'Rescheduled to ' + formatBlockRange(startHour, durationMinutes) + '.');
      }
    } catch (error) {
      notify(error.message, true);
    }
  });

  main.addEventListener('dragend', clearScheduleDrag);

  // Bottom-edge Pointer Resize for Time Blocks
  main.addEventListener('pointerdown', event => {
    const handle = event.target.closest('[data-resize-block]');
    if (!handle) return;
    const blockEl = handle.closest('[data-timeblock-id]');
    const canvas = handle.closest('#schedule-canvas');
    if (!blockEl || !canvas) return;
    event.preventDefault();
    event.stopPropagation();
    handle.setPointerCapture?.(event.pointerId);
    const startHour = Number(blockEl.dataset.startHour);
    const initialDuration = Number(blockEl.dataset.duration);
    resizeState = {
      pointerId: event.pointerId,
      blockId: handle.dataset.resizeBlock,
      date: canvas.dataset.scheduleDate || activeDate(),
      blockEl,
      canvas,
      startHour,
      initialDuration,
      nextDuration: initialDuration,
      startY: event.clientY,
    };
    blockEl.classList.add('is-resizing');
  });

  main.addEventListener('pointermove', event => {
    if (!resizeState || event.pointerId !== resizeState.pointerId) return;
    const { canvas, blockEl, startHour, initialDuration, startY } = resizeState;
    const rect = canvas.getBoundingClientRect();
    const pxPerMinute = rect.height / (TOTAL_HOURS * 60);
    const deltaMinutes = (event.clientY - startY) / pxPerMinute;
    const snapped = Math.round((initialDuration + deltaMinutes) / 30) * 30;
    const maxMinutes = Math.round((scheduleEndHour - startHour) * 60);
    const nextDuration = Math.max(30, Math.min(maxMinutes, snapped));
    resizeState.nextDuration = nextDuration;
    const heightPct = (nextDuration / 60 / TOTAL_HOURS) * 100;
    blockEl.style.height = heightPct.toFixed(3) + '%';
    const timeLabel = blockEl.querySelector('.schedule-block-time');
    if (timeLabel) {
      timeLabel.textContent = formatBlockRange(startHour, nextDuration) + ' · ' + durationLabel(nextDuration);
    }
  });

  async function finishResize(event) {
    if (!resizeState || event.pointerId !== resizeState.pointerId) return;
    const { blockId, date, blockEl, initialDuration, nextDuration } = resizeState;
    blockEl.classList.remove('is-resizing');
    resizeState = null;
    if (nextDuration === initialDuration) return;
    try {
      await mutate(() => request('/daily-plans/' + date + '/time-blocks/' + blockId, {
        method: 'PATCH',
        body: { durationMinutes: nextDuration },
      }), 'Updated duration to ' + durationLabel(nextDuration) + '.');
    } catch (error) {
      notify(error.message, true);
      render();
    }
  }

  main.addEventListener('pointerup', finishResize);
  main.addEventListener('pointercancel', () => {
    if (!resizeState) return;
    resizeState.blockEl.classList.remove('is-resizing');
    resizeState = null;
    render();
  });

  const actions = {
    'schedule-prev-day': day => {
      uiState.scheduleDate = day;
      render();
    },
    'schedule-next-day': day => {
      uiState.scheduleDate = day;
      render();
    },
    'schedule-today': () => {
      uiState.scheduleDate = dateKey();
      render();
    },
    'schedule-quick-add': taskId => {
      const data = getData();
      const task = data.tasks.find(item => item.id === taskId);
      if (!task) return;
      const date = activeDate();
      const blocks = data.dailyPlans?.[date]?.timeBlocks ?? [];
      const rawMinutes = task.estimatedMinutes && task.estimatedMinutes > 0 ? task.estimatedMinutes : 60;
      const nowPos = currentNowPosition();
      const slot = nextAvailableSlot(blocks, rawMinutes, date === dateKey() ? nowPos.hour : 9);
      const { startHour, durationMinutes } = clampTimeBlock(slot, rawMinutes);
      return mutate(() => request('/daily-plans/' + date + '/time-blocks', {
        method: 'POST',
        body: {
          taskId: task.id,
          title: task.title,
          subjectId: task.subjectId,
          startHour,
          durationMinutes,
        },
      }), t('schedule.taskScheduled', { title: task.title, time: formatHourLabel(startHour) }));
    },
    'timeblock-adjust': composite => {
      const [blockId, deltaStr] = composite.split(':');
      const delta = Number(deltaStr);
      const date = activeDate();
      const data = getData();
      const block = data.dailyPlans?.[date]?.timeBlocks?.find(item => item.id === blockId);
      if (!block) return;
      const maxMinutes = Math.round((scheduleEndHour - block.startHour) * 60);
      const nextDuration = Math.max(30, Math.min(maxMinutes, block.durationMinutes + delta));
      if (nextDuration === block.durationMinutes) return;
      return mutate(() => request('/daily-plans/' + date + '/time-blocks/' + blockId, {
        method: 'PATCH',
        body: { durationMinutes: nextDuration },
      }), t('schedule.blockResized'));
    },
    'timeblock-delete': blockId => {
      const date = activeDate();
      return mutate(() => request('/daily-plans/' + date + '/time-blocks/' + blockId, {
        method: 'DELETE',
      }), t('schedule.blockRemoved'));
    },
    'timeblock-focus': blockId => {
      const date = activeDate();
      const data = getData();
      const block = data.dailyPlans?.[date]?.timeBlocks?.find(item => item.id === blockId);
      if (!block) return;
      if (block.taskId && data.tasks.some(task => task.id === block.taskId)) {
        startTaskFocus(block.taskId);
      } else if (block.subjectId && data.subjects.some(sub => sub.id === block.subjectId)) {
        startSubjectFocus(block.subjectId, block.title);
      } else if (data.subjects.length) {
        startSubjectFocus(data.subjects[0].id, block.title);
      }
    },
  };

  async function submitCustomBlock(form) {
    if (form.dataset.saving) return;
    const date = form.dataset.scheduleDate || activeDate();
    const title = form.elements.title.value.trim();
    if (!title) return;
    const subjectId = form.elements.subjectId.value || null;
    const rawStart = Number(form.elements.startHour.value);
    const rawDuration = Number(form.elements.durationMinutes.value) || 60;
    const { startHour, durationMinutes } = clampTimeBlock(rawStart, rawDuration);
    form.dataset.saving = 'true';
    try {
      await mutate(() => request('/daily-plans/' + date + '/time-blocks', {
        method: 'POST',
        body: { title, subjectId, startHour, durationMinutes },
      }), t('schedule.blockAdded'));
    } catch (error) {
      notify(error.message, true);
    } finally {
      delete form.dataset.saving;
    }
  }

  return { actions, submitCustomBlock };
}
