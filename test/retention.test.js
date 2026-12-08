import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeGoalProgress, computeWeeklyReviewStats, gradeReviewItem,
  isoWeekKey, isoWeekRange, shiftIsoWeek, splitReviewQueue,
} from '../public/js/retention.js';

test('spaced repetition ladder advances through 1d/3d/7d/14d/30d, caps at stage 4, and resets on again', () => {
  let item = { id: 'r1', title: 'BST rotations', subjectId: 's1', refType: 'custom', stage: 0, nextReviewDate: '2026-12-09', history: [] };
  item = gradeReviewItem(item, 'good', '2026-12-09');
  assert.equal(item.stage, 1);
  assert.equal(item.nextReviewDate, '2026-12-12'); // +3 days

  item = gradeReviewItem(item, 'good', '2026-12-12');
  assert.equal(item.stage, 2);
  assert.equal(item.nextReviewDate, '2026-12-19'); // +7 days

  item = gradeReviewItem(item, 'good', '2026-12-19');
  assert.equal(item.stage, 3);
  assert.equal(item.nextReviewDate, '2027-01-02'); // +14 days

  item = gradeReviewItem(item, 'good', '2027-01-02');
  assert.equal(item.stage, 4);
  assert.equal(item.nextReviewDate, '2027-02-01'); // +30 days

  // Capped at stage 4 (+30d)
  item = gradeReviewItem(item, 'good', '2027-02-01');
  assert.equal(item.stage, 4);
  assert.equal(item.nextReviewDate, '2027-03-03');

  // Review Again resets to stage 0 and schedules tomorrow (+1d)
  item = gradeReviewItem(item, 'again', '2027-03-03');
  assert.equal(item.stage, 0);
  assert.equal(item.nextReviewDate, '2027-03-04');
  assert.equal(item.history.length, 6);
  assert.equal(item.history.at(-1).result, 'again');

  const { due, upcoming } = splitReviewQueue([
    { id: 'a', title: 'Later', nextReviewDate: '2026-12-15' },
    { id: 'b', title: 'Today', nextReviewDate: '2026-12-09' },
    { id: 'c', title: 'Overdue', nextReviewDate: '2026-12-07' },
  ], '2026-12-09');
  assert.deepEqual(due.map(i => i.id), ['c', 'b']);
  assert.deepEqual(upcoming.map(i => i.id), ['a']);
});

test('ISO week calculations, weekly review metrics, and study goal rings compute accurately', () => {
  assert.equal(isoWeekKey('2026-12-09'), '2026-W50');
  const range = isoWeekRange('2026-W50');
  assert.equal(range.startDate, '2026-12-07');
  assert.equal(range.endDate, '2026-12-13');
  assert.equal(shiftIsoWeek('2026-W50', -1), '2026-W49');
  assert.equal(shiftIsoWeek('2026-W50', 1), '2026-W51');
  assert.equal(isoWeekRange('2026-W54'), null);
  assert.equal(isoWeekRange('2025-W53'), null);

  const data = {
    subjects: [
      { id: 's1', name: 'Algorithms', color: 'sage' },
      { id: 's2', name: 'Design', color: 'lavender' },
      { id: 's3', name: 'Writing', color: 'peach' },
    ],
    tasks: [
      { id: 't1', subjectId: 's1', status: 'Done', createdAt: '2026-12-07T08:00:00Z', completedAt: '2026-12-08T10:00:00Z' },
      { id: 't2', subjectId: 's2', status: 'In Progress', createdAt: '2026-12-08T08:00:00Z' },
    ],
    studySessions: [
      { id: 'p1', subjectId: 's1', date: '2026-12-02', durationMinutes: 60, focusRating: 4 },
      { id: 'w1', subjectId: 's1', date: '2026-12-07', durationMinutes: 90, focusRating: 5 },
      { id: 'w2', subjectId: 's2', date: '2026-12-09', durationMinutes: 60, focusRating: 3 },
      { id: 'w3', subjectId: 's1', date: '2026-12-09', durationMinutes: 70, focusRating: null },
    ],
    settings: { studyGoals: { dailyMinutes: 120, weeklyMinutes: 200 } },
  };

  const weekly = computeWeeklyReviewStats(data, '2026-W50');
  assert.equal(weekly.totalMinutes, 220);
  assert.equal(weekly.prevMinutes, 60);
  assert.equal(weekly.deltaMinutes, 160);
  assert.equal(weekly.completedCount, 1);
  assert.equal(weekly.createdCount, 2);
  assert.equal(weekly.completionRate, 50);
  assert.equal(weekly.avgFocusRating, 4);
  assert.equal(weekly.mostStudied.subject.id, 's1');
  assert.deepEqual(weekly.neglectedSubjects.map(s => s.id), ['s3']);

  const goals = computeGoalProgress(data, '2026-12-09');
  assert.equal(goals.daily.logged, 130);
  assert.equal(goals.daily.reached, true);
  assert.equal(goals.daily.remaining, 0);
  assert.equal(goals.weekly.logged, 220);
  assert.equal(goals.weekly.reached, true);
});
