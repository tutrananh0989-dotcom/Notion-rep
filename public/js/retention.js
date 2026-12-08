import { dayMs, studyDate } from './study.js';

export const reviewIntervals = [1, 3, 7, 14, 30];
export const maxReviewStage = reviewIntervals.length - 1;
export const reviewRefTypes = ['custom', 'note', 'file', 'link'];
export const reviewResults = ['good', 'again'];
export const isoWeekPattern = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/;

export const defaultStudyGoals = () => ({ dailyMinutes: 120, weeklyMinutes: 720 });

const rangeShortFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const rangeFullFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });

export function addDaysToDate(dateStr, days) {
  const base = Date.parse(dateStr + 'T00:00:00Z');
  if (Number.isNaN(base)) return studyDate();
  return new Date(base + days * dayMs).toISOString().slice(0, 10);
}

export function daysBetween(fromDate, toDate) {
  return Math.round((Date.parse(toDate + 'T00:00:00Z') - Date.parse(fromDate + 'T00:00:00Z')) / dayMs);
}

export function intervalForStage(stage) {
  const index = Math.max(0, Math.min(maxReviewStage, Number(stage) || 0));
  return reviewIntervals[index];
}

export function nextReviewDateForStage(stage, baseDate = studyDate()) {
  return addDaysToDate(baseDate, intervalForStage(stage));
}

export function gradeReviewItem(item, result, today = studyDate(), nowIso = new Date().toISOString()) {
  const currentStage = Math.max(0, Math.min(maxReviewStage, Number(item.stage) || 0));
  const nextStage = result === 'good' ? Math.min(currentStage + 1, maxReviewStage) : 0;
  const nextReviewDate = nextReviewDateForStage(nextStage, today);
  const history = Array.isArray(item.history) ? [...item.history] : [];
  history.push({ date: today, result });
  return {
    ...item,
    stage: nextStage,
    nextReviewDate,
    lastReviewedAt: nowIso,
    history,
  };
}

export function splitReviewQueue(items = [], today = studyDate()) {
  const byDate = (a, b) => a.nextReviewDate.localeCompare(b.nextReviewDate) || a.title.localeCompare(b.title);
  const due = items.filter(item => item.nextReviewDate <= today).sort(byDate);
  const upcoming = items.filter(item => item.nextReviewDate > today).sort(byDate);
  return { due, upcoming };
}

export function isoWeekKey(dateStr = studyDate()) {
  const parsed = new Date(dateStr + 'T00:00:00Z');
  if (Number.isNaN(parsed.getTime())) return isoWeekKey(studyDate());
  const dayNum = parsed.getUTCDay() || 7;
  parsed.setUTCDate(parsed.getUTCDate() + 4 - dayNum);
  const year = parsed.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil((((parsed - yearStart) / dayMs) + 1) / 7);
  return year + '-W' + String(week).padStart(2, '0');
}

export function isoWeekRange(weekKey) {
  const match = typeof weekKey === 'string' && weekKey.match(isoWeekPattern);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  // ISO week 1 always contains January 4th.
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = new Date(Date.UTC(year, 0, 4 - (jan4Day - 1)));
  const start = new Date(week1Monday.getTime() + (week - 1) * 7 * dayMs);
  const startDate = start.toISOString().slice(0, 10);
  if (isoWeekKey(startDate) !== weekKey) return null;
  const end = new Date(start.getTime() + 6 * dayMs);
  const endDate = end.toISOString().slice(0, 10);
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  const label = (sameYear ? rangeShortFormat.format(start) : rangeFullFormat.format(start)) + ' – ' + rangeFullFormat.format(end);
  return { weekKey, startDate, endDate, label };
}

export function shiftIsoWeek(weekKey, deltaWeeks) {
  const range = isoWeekRange(weekKey);
  if (!range) return isoWeekKey();
  return isoWeekKey(addDaysToDate(range.startDate, deltaWeeks * 7));
}

function taskDateInRange(dateStr, startDate, endDate) {
  return Boolean(dateStr) && dateStr >= startDate && dateStr <= endDate;
}

export function computeWeeklyReviewStats(data, weekKey) {
  const range = isoWeekRange(weekKey) ?? isoWeekRange(isoWeekKey());
  const prevKey = shiftIsoWeek(range.weekKey, -1);
  const prevRange = isoWeekRange(prevKey);

  const sessions = data.studySessions ?? [];
  const weekSessions = sessions.filter(s => s.date >= range.startDate && s.date <= range.endDate);
  const prevSessions = sessions.filter(s => s.date >= prevRange.startDate && s.date <= prevRange.endDate);

  const totalMinutes = weekSessions.reduce((sum, s) => sum + s.durationMinutes, 0);
  const prevMinutes = prevSessions.reduce((sum, s) => sum + s.durationMinutes, 0);
  const deltaMinutes = totalMinutes - prevMinutes;
  const deltaPercent = prevMinutes > 0 ? Math.round((deltaMinutes / prevMinutes) * 100) : null;

  const ratedSessions = weekSessions.filter(s => Number.isSafeInteger(s.focusRating) && s.focusRating >= 1 && s.focusRating <= 5);
  const avgFocusRating = ratedSessions.length
    ? Number((ratedSessions.reduce((sum, s) => sum + s.focusRating, 0) / ratedSessions.length).toFixed(1))
    : null;

  const tasks = data.tasks ?? [];
  const createdTasks = tasks.filter(task => taskDateInRange(task.createdAt?.slice(0, 10), range.startDate, range.endDate));
  const completedTasks = tasks.filter(task => {
    const recurringDone = taskDateInRange(task.recurrence?.lastCompletedDate, range.startDate, range.endDate);
    if (recurringDone) return true;
    if (task.status !== 'Done') return false;
    const completedDay = task.completedAt?.slice(0, 10) || task.deadline || task.createdAt?.slice(0, 10);
    return taskDateInRange(completedDay, range.startDate, range.endDate);
  });
  const createdCount = createdTasks.length;
  const completedCount = completedTasks.length;
  const completionRate = createdCount > 0
    ? Math.min(100, Math.round((completedCount / createdCount) * 100))
    : (completedCount > 0 ? 100 : 0);

  const subjectMinutes = new Map();
  for (const s of weekSessions) {
    subjectMinutes.set(s.subjectId, (subjectMinutes.get(s.subjectId) ?? 0) + s.durationMinutes);
  }

  const subjects = data.subjects ?? [];
  const subjectBreakdown = subjects
    .map(subject => ({ subject, minutes: subjectMinutes.get(subject.id) ?? 0 }))
    .sort((a, b) => b.minutes - a.minutes || a.subject.name.localeCompare(b.subject.name));

  const mostStudied = subjectBreakdown.find(entry => entry.minutes > 0) ?? null;
  const neglectedSubjects = subjectBreakdown.filter(entry => entry.minutes === 0).map(entry => entry.subject);

  return {
    range,
    prevRange,
    sessionCount: weekSessions.length,
    totalMinutes,
    prevMinutes,
    deltaMinutes,
    deltaPercent,
    completedCount,
    createdCount,
    completionRate,
    avgFocusRating,
    ratedCount: ratedSessions.length,
    mostStudied,
    neglectedSubjects,
    subjectBreakdown,
  };
}

export function computeGoalProgress(data, today = studyDate()) {
  const goals = { ...defaultStudyGoals(), ...(data.settings?.studyGoals ?? {}) };
  const dailyGoal = Math.max(1, Number(goals.dailyMinutes) || 120);
  const weeklyGoal = Math.max(1, Number(goals.weeklyMinutes) || 720);
  const week = isoWeekRange(isoWeekKey(today));
  const sessions = data.studySessions ?? [];

  const todayMinutes = sessions
    .filter(s => s.date === today)
    .reduce((sum, s) => sum + s.durationMinutes, 0);
  const weekMinutes = sessions
    .filter(s => s.date >= week.startDate && s.date <= week.endDate)
    .reduce((sum, s) => sum + s.durationMinutes, 0);

  const build = (logged, goal) => ({
    logged,
    goal,
    percent: Math.round((logged / goal) * 100),
    clampedPercent: Math.min(100, (logged / goal) * 100),
    remaining: Math.max(0, goal - logged),
    reached: logged >= goal,
  });

  return {
    daily: build(todayMinutes, dailyGoal),
    weekly: { ...build(weekMinutes, weeklyGoal), weekLabel: week.label, weekKey: week.weekKey },
  };
}
