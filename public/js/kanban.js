import { request } from './api.js';
import { groupTasksByStatus, kanbanStatuses } from './execution-model.js';
import { statusLabel, t } from './i18n.js';
import { isRecurring, subtaskStats } from './planner.js';
import { durationLabel } from './study.js';
import {
  action, colors, dateKey, dueLabel, empty, formatDay, html, icon, iconAction,
  priorityBadge, recurrenceBadge, subjectMark, subjectUrl,
} from './ui.js';

const columnSlugs = {
  'Not Started': 'waiting',
  'In Progress': 'progress',
  'Needs Review': 'review',
  Done: 'done',
};

export function taskViewSwitcher(currentView = 'list', scope = 'global') {
  const views = [
    ['list', t('tasks.viewList'), 'list-todo'],
    ['roadmap', t('tasks.viewRoadmap'), 'route'],
    ['kanban', t('tasks.viewKanban'), 'kanban'],
  ];
  return '<div class="segmented task-view-switcher" role="group" aria-label="' + html(t('tasks.viewSwitcherLabel')) + '">' +
    views.map(([key, label, glyph]) =>
      '<button type="button" data-action="set-task-view" data-id="' + html(scope + ':' + key) +
      '" aria-pressed="' + (currentView === key) + '">' +
      icon(glyph) + '<span>' + html(label) + '</span></button>').join('') +
  '</div>';
}

function kanbanSubjectChip(subject) {
  if (!subject) return '';
  const color = Object.hasOwn(colors, subject.color) ? subject.color : 'gray';
  return '<a href="' + subjectUrl(subject.id) + '" class="badge roadmap-subject kanban-subject-chip tone-' + color + '">' +
    subjectMark(subject, 'tiny-mark') + '<span>' + html(subject.name) + '</span></a>';
}

function kanbanCard(task, subjects, showSubject, today) {
  const subject = subjects.get(task.subjectId);
  const overdue = task.status !== 'Done' && task.deadline && task.deadline < today;
  const stats = subtaskStats(task);
  const dueMarkup = task.deadline
    ? '<span class="kanban-card-due' + (overdue ? ' is-overdue' : '') + '">' +
        icon('calendar-days') +
        (overdue ? html(t('tasks.overdue')) + ' · ' + html(formatDay(task.deadline)) : html(dueLabel(task.deadline))) +
      '</span>'
    : '';
  const estMarkup = task.estimatedMinutes
    ? '<span class="kanban-card-est">' + icon('clock') + html(durationLabel(task.estimatedMinutes)) + '</span>'
    : '';
  const subtaskBar = stats.total
    ? '<div class="kanban-subtask-bar" title="' + html(t('subtasks.toggle', { done: stats.done, total: stats.total })) + '">' +
        '<span class="kanban-subtask-track"><span style="width:' + stats.percent + '%"></span></span>' +
        '<small>' + stats.done + '/' + stats.total + '</small>' +
      '</div>'
    : '';

  return '<article class="kanban-card' + (task.status === 'Done' ? ' is-done' : '') +
    '" draggable="true" data-kanban-task="' + html(task.id) + '" data-kanban-status="' + html(task.status) + '">' +
    '<div class="kanban-card-top">' +
      '<div class="kanban-card-badges">' +
        (showSubject ? kanbanSubjectChip(subject) : '') +
        priorityBadge(task.priority) +
        recurrenceBadge(task, true) +
      '</div>' +
      '<span class="kanban-card-grip" aria-hidden="true" title="Drag card to another status column">' + icon('grip-vertical') + '</span>' +
    '</div>' +
    '<h4 class="kanban-card-heading">' +
      '<button type="button" class="kanban-card-title' + (task.status === 'Done' ? ' completed-title' : '') +
        '" data-action="open-roadmap-task" data-id="' + html(task.id) + '">' + html(task.title) + '</button>' +
    '</h4>' +
    subtaskBar +
    '<div class="kanban-card-footer">' +
      '<div class="kanban-card-dates">' + dueMarkup + estMarkup + '</div>' +
      '<div class="kanban-card-actions">' +
        iconAction(t('tasks.startFocus'), 'start-focus', 'play', task.id) +
        iconAction(t('tasks.editTask'), 'edit-task', 'pencil', task.id) +
      '</div>' +
    '</div>' +
  '</article>';
}

export function kanbanBoard(data, filters = {}, subjectId = '') {
  const effectiveSubjectId = subjectId || filters.kanbanSubjectId || '';
  const { totalScoped, totalFiltered, columns } = groupTasksByStatus(
    data.tasks,
    filters,
    effectiveSubjectId,
    data.roadmapOrder,
  );
  if (!totalScoped && !filters.kanbanSubjectId) {
    return empty('kanban', t('tasks.noTasksTitle'), t('tasks.noTasksDesc'),
      action(t('common.newTask'), 'new-task', { glyph: 'plus', style: 'primary', id: subjectId || undefined }));
  }
  if (!totalFiltered && (filters.search?.trim() || filters.priority || filters.kanbanSubjectId)) {
    return empty('search', t('tasks.noMatchTitle'), t('tasks.noMatchDesc'),
      action(t('tasks.clearFilters'), 'clear-filters'));
  }

  const subjects = new Map(data.subjects.map(item => [item.id, item]));
  const showSubject = !subjectId;
  const today = dateKey();

  const colsMarkup = kanbanStatuses.map(status => {
    const slug = columnSlugs[status] || 'waiting';
    const label = statusLabel(status);
    const items = columns.get(status) || [];
    const cards = items.length
      ? items.map(task => kanbanCard(task, subjects, showSubject, today)).join('')
      : '<div class="kanban-empty-slot"><span>' + html(t('kanban.emptyColumn')) + '</span></div>';

    return '<section class="kanban-column kanban-tone-' + slug + '" data-kanban-column="' + html(status) +
      '" aria-label="' + html(label) + ' (' + items.length + ')">' +
      '<header class="kanban-col-header">' +
        '<div class="kanban-col-title">' +
          '<span class="kanban-col-dot"></span>' +
          '<h3>' + html(label) + '</h3>' +
          '<span class="kanban-col-count" data-kanban-count>' + items.length + '</span>' +
        '</div>' +
        '<button type="button" class="icon-button kanban-add-btn" data-action="kanban-new-task" data-id="' +
          html(status + ':' + (effectiveSubjectId || '')) + '" title="' + html(t('kanban.addCard')) +
          '" aria-label="' + html(t('kanban.addCard')) + '">' + icon('plus') + '</button>' +
      '</header>' +
      '<div class="kanban-drop-indicator" aria-hidden="true"><span>' + html(label) + '</span></div>' +
      '<div class="kanban-col-body">' + cards + '</div>' +
    '</section>';
  }).join('');

  return '<div class="kanban-board" role="region" aria-label="' + html(t('kanban.boardAria')) + '">' + colsMarkup + '</div>';
}

export function createKanbanController({ main, getData, mutate, notify }) {
  let draggedCard = null;
  let activeColumn = null;

  function clearColumnHighlight() {
    if (activeColumn) {
      activeColumn.classList.remove('is-drop-target', 'is-same-column');
      activeColumn = null;
    }
  }

  function endDrag() {
    if (draggedCard) {
      draggedCard.classList.remove('is-kanban-dragging');
      draggedCard = null;
    }
    main.querySelector('.kanban-board')?.classList.remove('is-board-dragging');
    clearColumnHighlight();
  }

  main.addEventListener('dragstart', event => {
    const card = event.target.closest('[data-kanban-task]');
    if (!card) return;
    draggedCard = card;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', card.dataset.kanbanTask);
    card.classList.add('is-kanban-dragging');
    card.closest('.kanban-board')?.classList.add('is-board-dragging');
  });

  main.addEventListener('dragover', event => {
    if (!draggedCard?.isConnected) return;
    const column = event.target.closest('[data-kanban-column]');
    if (!column) {
      clearColumnHighlight();
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (column !== activeColumn) {
      clearColumnHighlight();
      activeColumn = column;
      const same = column.dataset.kanbanColumn === draggedCard.dataset.kanbanStatus;
      column.classList.add(same ? 'is-same-column' : 'is-drop-target');
    }
  });

  main.addEventListener('dragleave', event => {
    if (!activeColumn) return;
    if (!activeColumn.contains(event.relatedTarget)) {
      clearColumnHighlight();
    }
  });

  main.addEventListener('drop', async event => {
    if (!draggedCard?.isConnected) return;
    const column = event.target.closest('[data-kanban-column]');
    if (!column) {
      endDrag();
      return;
    }
    event.preventDefault();
    const taskId = draggedCard.dataset.kanbanTask;
    const fromStatus = draggedCard.dataset.kanbanStatus;
    const toStatus = column.dataset.kanbanColumn;
    const cardNode = draggedCard;
    const sourceCol = cardNode.closest('[data-kanban-column]');
    endDrag();

    if (!toStatus || fromStatus === toStatus) return;

    // Optimistic DOM move for instant visual responsiveness
    const targetBody = column.querySelector('.kanban-col-body');
    if (targetBody) {
      targetBody.querySelector('.kanban-empty-slot')?.remove();
      targetBody.prepend(cardNode);
      cardNode.dataset.kanbanStatus = toStatus;
      const destCount = column.querySelector('[data-kanban-count]');
      if (destCount) destCount.textContent = String(targetBody.querySelectorAll('[data-kanban-task]').length);
      if (sourceCol) {
        const srcBody = sourceCol.querySelector('.kanban-col-body');
        const remaining = srcBody ? srcBody.querySelectorAll('[data-kanban-task]').length : 0;
        const srcCount = sourceCol.querySelector('[data-kanban-count]');
        if (srcCount) srcCount.textContent = String(remaining);
        if (srcBody && remaining === 0) {
          srcBody.innerHTML = '<div class="kanban-empty-slot"><span>' + html(t('kanban.emptyColumn')) + '</span></div>';
        }
      }
    }

    try {
      const data = getData();
      const task = data.tasks.find(item => item.id === taskId);
      if (!task) return;
      const rollingOver = task.status !== 'Done' && toStatus === 'Done' && isRecurring(task);
      const body = rollingOver ? { status: toStatus, completedDate: dateKey() } : { status: toStatus };
      await mutate(() => request('/tasks/' + taskId, {
        method: 'PATCH',
        body,
      }), undefined, updated => {
        if (rollingOver && updated.status === 'Not Started' && updated.deadline) {
          notify(t('recurrence.rolledOver', { date: updated.deadline }), false, {
            label: t('recurrence.stopRepeating'),
            action: 'stop-recurrence-done',
            id: updated.id,
          });
        } else {
          notify(t('kanban.movedTo', { status: statusLabel(toStatus) }));
        }
      });
    } catch (error) {
      notify(error.message, true);
    }
  });

  main.addEventListener('dragend', endDrag);
}
