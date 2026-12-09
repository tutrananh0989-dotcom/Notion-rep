import { dayMs } from './study.js';
import { t, weekdayShort } from './i18n.js';

export const frequencies = ['daily', 'weekdays', 'weekly'];
export const shortWeekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const priorityRank = { High: 0, Medium: 1, Low: 2 };

export function parseUtcDate(dateStr) {
  return Date.parse(dateStr + 'T00:00:00Z');
}

export function addDays(dateStr, offset) {
  return new Date(parseUtcDate(dateStr) + offset * dayMs).toISOString().slice(0, 10);
}

export function dayDiff(startStr, endStr) {
  return Math.round((parseUtcDate(endStr) - parseUtcDate(startStr)) / dayMs);
}

export function dayOfWeek(dateStr) {
  return new Date(parseUtcDate(dateStr)).getUTCDay();
}

export function isRecurring(task) {
  return Boolean(task?.recurrence?.enabled);
}

export function recurrenceSummary(recurrence) {
  if (!recurrence?.enabled) return '';
  if (recurrence.frequency === 'daily') return t('recurrence.daily');
  if (recurrence.frequency === 'weekdays') return t('recurrence.weekdays');
  if (recurrence.frequency === 'weekly') {
    const days = (recurrence.daysOfWeek || []).map(day => weekdayShort(day)).filter(Boolean);
    return days.length ? t('recurrence.weekly') + ' · ' + days.join(', ') : t('recurrence.weekly');
  }
  return '';
}

export function nextOccurrenceAfter(baseDateStr, recurrence) {
  const frequency = recurrence?.frequency || 'daily';
  const weeklyDays = frequency === 'weekly'
    ? (recurrence?.daysOfWeek?.length ? recurrence.daysOfWeek : [dayOfWeek(baseDateStr)])
    : null;
  for (let offset = 1; offset <= 14; offset++) {
    const candidate = addDays(baseDateStr, offset);
    const dow = dayOfWeek(candidate);
    if (frequency === 'daily') return candidate;
    if (frequency === 'weekdays' && dow >= 1 && dow <= 5) return candidate;
    if (frequency === 'weekly' && weeklyDays.includes(dow)) return candidate;
  }
  return addDays(baseDateStr, 1);
}

export function calculateNextOccurrence(task, completedDate) {
  const anchor = task.deadline || task.startDate || completedDate;
  const base = anchor > completedDate ? anchor : completedDate;
  const nextDeadline = nextOccurrenceAfter(base, task.recurrence);
  const span = task.startDate && task.deadline && task.deadline >= task.startDate
    ? dayDiff(task.startDate, task.deadline)
    : 0;
  const rawStart = addDays(nextDeadline, -span);
  const minStart = addDays(completedDate, 1);
  const nextStartDate = rawStart < minStart ? (minStart <= nextDeadline ? minStart : nextDeadline) : rawStart;
  return {
    startDate: nextStartDate,
    deadline: nextDeadline,
    lastCompletedDate: completedDate,
  };
}

export function subtaskStats(task) {
  const subtasks = Array.isArray(task?.subtasks) ? task.subtasks : [];
  const total = subtasks.length;
  const done = subtasks.filter(item => item.done).length;
  const percent = total ? Math.round(done / total * 100) : 0;
  return { total, done, percent, allDone: total > 0 && done === total };
}

export function taskTouchesDay(task, day) {
  if (!task || task.status === 'Done') return false;
  if (task.startDate && task.deadline) return task.startDate <= day && day <= task.deadline;
  if (task.deadline) return task.deadline === day;
  if (task.startDate) return task.startDate === day;
  return false;
}

export function taskDailyMinutes(task, day) {
  if (!taskTouchesDay(task, day)) return 0;
  const total = task.estimatedMinutes;
  if (!total || total <= 0) return 0;
  if (task.startDate && task.deadline && task.deadline >= task.startDate) {
    const span = dayDiff(task.startDate, task.deadline) + 1;
    return Math.round(total / span);
  }
  return total;
}

export function capacityState(minutes, capacity) {
  const limit = capacity > 0 ? capacity : 240;
  if (minutes > limit) return 'overloaded';
  if (minutes * 100 >= limit * 80) return 'near-limit';
  return 'normal';
}

export function computeWorkloadRadar(tasks, today, capacity = 240, daysCount = 7, subjectId = '') {
  const active = tasks.filter(task => task.status !== 'Done' && (!subjectId || task.subjectId === subjectId));
  const limit = capacity > 0 ? capacity : 240;
  return Array.from({ length: daysCount }, (_, index) => {
    const date = addDays(today, index);
    const matching = [];
    let minutes = 0;
    for (const task of active) {
      if (!taskTouchesDay(task, date)) continue;
      const share = taskDailyMinutes(task, date);
      minutes += share;
      matching.push({ task, dailyMinutes: share });
    }
    const percent = Math.round(minutes / limit * 100);
    return {
      date,
      isToday: index === 0,
      minutes,
      capacity: limit,
      percent,
      barPercent: Math.min(100, percent),
      state: capacityState(minutes, limit),
      taskCount: matching.length,
      items: matching,
    };
  });
}

function sortTodayTasks(list) {
  return [...list].sort((a, b) =>
    (a.deadline || '\uffff').localeCompare(b.deadline || '\uffff') ||
    (priorityRank[a.priority] ?? 1) - (priorityRank[b.priority] ?? 1) ||
    a.title.localeCompare(b.title));
}

export function computeTodayGroups(data, today) {
  const tomorrow = addDays(today, 1);
  const byId = new Map(data.tasks.map(task => [task.id, task]));
  const rawPinned = data.dailyPlans?.[today]?.topThreeTaskIds ?? [];
  const pinnedIds = rawPinned.filter(id => byId.has(id)).slice(0, 3);
  const topThree = pinnedIds.map(id => byId.get(id));
  const active = data.tasks.filter(task => task.status !== 'Done');
  const overdue = sortTodayTasks(active.filter(task => task.deadline && task.deadline < today));
  const dueSoon = sortTodayTasks(active.filter(task => task.deadline && task.deadline >= today && task.deadline <= tomorrow));
  const scheduledToday = sortTodayTasks(active.filter(task => task.startDate === today || task.status === 'In Progress' || task.status === 'Needs Review'));
  return { today, tomorrow, pinnedIds, topThree, overdue, dueSoon, scheduledToday };
}
