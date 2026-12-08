import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calculateNextOccurrence, capacityState, computeTodayGroups, computeWorkloadRadar,
  recurrenceSummary, subtaskStats, taskDailyMinutes,
} from '../public/js/planner.js';

test('recurring rollover computes next valid startDate and deadline for daily, weekdays, and weekly', () => {
  // Daily task completed on deadline
  const dailyTask = {
    startDate: '2026-12-09',
    deadline: '2026-12-09',
    recurrence: { enabled: true, frequency: 'daily' },
  };
  assert.deepEqual(calculateNextOccurrence(dailyTask, '2026-12-09'), {
    startDate: '2026-12-10',
    deadline: '2026-12-10',
    lastCompletedDate: '2026-12-09',
  });

  // Weekdays task completed on Friday 2026-12-11 rolls over to Monday 2026-12-14
  const weekdayTask = {
    startDate: '2026-12-11',
    deadline: '2026-12-11',
    recurrence: { enabled: true, frequency: 'weekdays' },
  };
  assert.deepEqual(calculateNextOccurrence(weekdayTask, '2026-12-11'), {
    startDate: '2026-12-14',
    deadline: '2026-12-14',
    lastCompletedDate: '2026-12-11',
  });

  // Weekly task on Mon (1) and Thu (4) completed on Wed 2026-12-09 rolls to Thu 2026-12-10
  const weeklyMulti = {
    startDate: '',
    deadline: '2026-12-09',
    recurrence: { enabled: true, frequency: 'weekly', daysOfWeek: [1, 4] },
  };
  assert.deepEqual(calculateNextOccurrence(weeklyMulti, '2026-12-09'), {
    startDate: '2026-12-10',
    deadline: '2026-12-10',
    lastCompletedDate: '2026-12-09',
  });

  // Weekly task with 2-day span completed on Wed 2026-12-09 rolls to next Wed 2026-12-16 (start Mon 2026-12-14)
  const weeklySpan = {
    startDate: '2026-12-07',
    deadline: '2026-12-09',
    recurrence: { enabled: true, frequency: 'weekly', daysOfWeek: [3] },
  };
  assert.deepEqual(calculateNextOccurrence(weeklySpan, '2026-12-09'), {
    startDate: '2026-12-14',
    deadline: '2026-12-16',
    lastCompletedDate: '2026-12-09',
  });

  // Overdue daily task never schedules in the past
  const overdueDaily = {
    startDate: '2026-12-01',
    deadline: '2026-12-02',
    recurrence: { enabled: true, frequency: 'daily' },
  };
  assert.deepEqual(calculateNextOccurrence(overdueDaily, '2026-12-09'), {
    startDate: '2026-12-10',
    deadline: '2026-12-10',
    lastCompletedDate: '2026-12-09',
  });

  assert.equal(recurrenceSummary({ enabled: true, frequency: 'weekly', daysOfWeek: [1, 3, 5] }), 'Weekly · Mon, Wed, Fri');
});

test('subtaskStats and workload capacity radar compute progress and load thresholds accurately', () => {
  assert.deepEqual(subtaskStats({ subtasks: [] }), { total: 0, done: 0, percent: 0, allDone: false });
  assert.deepEqual(subtaskStats({
    subtasks: [{ id: '1', title: 'A', done: true }, { id: '2', title: 'B', done: false }, { id: '3', title: 'C', done: true }],
  }), { total: 3, done: 2, percent: 67, allDone: false });
  assert.deepEqual(subtaskStats({
    subtasks: [{ id: '1', title: 'A', done: true }, { id: '2', title: 'B', done: true }],
  }), { total: 2, done: 2, percent: 100, allDone: true });

  assert.equal(capacityState(191, 240), 'normal');
  assert.equal(capacityState(192, 240), 'near-limit');
  assert.equal(capacityState(240, 240), 'near-limit');
  assert.equal(capacityState(241, 240), 'overloaded');

  const tasks = [
    { id: 't1', subjectId: 's1', title: 'Range', status: 'In Progress', startDate: '2026-12-09', deadline: '2026-12-10', estimatedMinutes: 120 },
    { id: 't2', subjectId: 's1', title: 'Single', status: 'Not Started', startDate: '', deadline: '2026-12-10', estimatedMinutes: 140 },
    { id: 't3', subjectId: 's2', title: 'Overload', status: 'Not Started', startDate: '2026-12-11', deadline: '2026-12-11', estimatedMinutes: 260 },
    { id: 't4', subjectId: 's1', title: 'Done task', status: 'Done', startDate: '2026-12-09', deadline: '2026-12-09', estimatedMinutes: 300 },
  ];
  assert.equal(taskDailyMinutes(tasks[0], '2026-12-09'), 60);
  const radar = computeWorkloadRadar(tasks, '2026-12-09', 240, 7);
  assert.equal(radar.length, 7);
  assert.equal(radar[0].minutes, 60);
  assert.equal(radar[0].state, 'normal');
  assert.equal(radar[1].minutes, 200);
  assert.equal(radar[1].state, 'near-limit');
  assert.equal(radar[2].minutes, 260);
  assert.equal(radar[2].state, 'overloaded');
});

test('computeTodayGroups aggregates Top 3, Overdue, Due Soon, and Scheduled Today', () => {
  const data = {
    dailyPlans: { '2026-12-09': { topThreeTaskIds: ['t3', 'missing', 't1'] } },
    tasks: [
      { id: 't1', title: 'Past due', status: 'Not Started', priority: 'High', startDate: '', deadline: '2026-12-07' },
      { id: 't2', title: 'Due tomorrow', status: 'Not Started', priority: 'Medium', startDate: '', deadline: '2026-12-10' },
      { id: 't3', title: 'In progress later', status: 'In Progress', priority: 'Low', startDate: '', deadline: '2026-12-15' },
      { id: 't4', title: 'Starts today', status: 'Not Started', priority: 'High', startDate: '2026-12-09', deadline: '2026-12-14' },
      { id: 't5', title: 'Completed', status: 'Done', priority: 'High', startDate: '2026-12-09', deadline: '2026-12-09' },
    ],
  };
  const groups = computeTodayGroups(data, '2026-12-09');
  assert.deepEqual(groups.pinnedIds, ['t3', 't1']);
  assert.deepEqual(groups.overdue.map(t => t.id), ['t1']);
  assert.deepEqual(groups.dueSoon.map(t => t.id), ['t2']);
  assert.deepEqual(groups.scheduledToday.map(t => t.id), ['t4', 't3']);
});
