import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clampTimeBlock, computeMilestoneStatus, deriveTemplateFromSubject,
  formatBlockRange, formatHourLabel, groupTasksByStatus, isValidStartHour,
  kanbanStatuses, layoutTimeBlocks, nextAvailableSlot, sortMilestones,
  starterTemplates, unscheduledTasksForDay,
} from '../public/js/execution-model.js';

test('time blocking helpers validate 30-min increments, format ranges, pack overlapping blocks, and filter unscheduled tasks', () => {
  assert.equal(isValidStartHour(9), true);
  assert.equal(isValidStartHour(9.5), true);
  assert.equal(isValidStartHour(0), true);
  assert.equal(isValidStartHour(23.5), true);
  assert.equal(isValidStartHour(9.25), false);
  assert.equal(isValidStartHour(24), false);
  assert.equal(isValidStartHour(-0.5), false);

  assert.equal(formatHourLabel(6), '06:00');
  assert.equal(formatHourLabel(9.5), '09:30');
  assert.equal(formatBlockRange(9.5, 90), '09:30 – 11:00');

  assert.deepEqual(clampTimeBlock(23.5, 120), { startHour: 23.5, durationMinutes: 30 });
  assert.deepEqual(clampTimeBlock(5, 45), { startHour: 6, durationMinutes: 45 });

  const blocks = [
    { id: 'b1', taskId: 't1', title: 'Block A', startHour: 9, durationMinutes: 90 },   // 09:00-10:30
    { id: 'b2', taskId: null, title: 'Block B', startHour: 10, durationMinutes: 60 },  // 10:00-11:00 (overlaps b1)
    { id: 'b3', taskId: null, title: 'Block C', startHour: 13, durationMinutes: 60 },  // 13:00-14:00 (separate)
  ];
  const positioned = layoutTimeBlocks(blocks, 6, 24);
  assert.equal(positioned.length, 3);
  const p1 = positioned.find(p => p.block.id === 'b1');
  const p2 = positioned.find(p => p.block.id === 'b2');
  const p3 = positioned.find(p => p.block.id === 'b3');
  assert.equal(p1.totalCols, 2);
  assert.equal(p2.totalCols, 2);
  assert.notEqual(p1.col, p2.col);
  assert.equal(p3.totalCols, 1);
  assert.equal(p3.col, 0);

  // Next available slot skips 09:00..11:00 and picks 11:00
  assert.equal(nextAvailableSlot(blocks, 60, 9), 11);

  const unscheduled = unscheduledTasksForDay({
    dailyPlans: {
      '2026-12-09': {
        topThreeTaskIds: ['t2'],
        timeBlocks: blocks,
      },
    },
    tasks: [
      { id: 't1', title: 'Already scheduled', status: 'In Progress', priority: 'High', startDate: '2026-12-09', deadline: '2026-12-09' },
      { id: 't2', title: 'Pinned today', status: 'Not Started', priority: 'Medium', startDate: '', deadline: '2026-12-20' },
      { id: 't3', title: 'Needs review task', status: 'Needs Review', priority: 'High', startDate: '', deadline: '2026-12-18' },
      { id: 't4', title: 'Future backlog', status: 'Not Started', priority: 'Low', startDate: '', deadline: '2026-12-25' },
      { id: 't5', title: 'Finished', status: 'Done', priority: 'High', startDate: '2026-12-09', deadline: '2026-12-09' },
    ],
  }, '2026-12-09');
  assert.deepEqual(unscheduled.todayUnscheduled.map(t => t.id), ['t2', 't3']);
  assert.deepEqual(unscheduled.otherUnscheduled.map(t => t.id), ['t4']);
});

test('milestone countdown and Kanban 4-column grouping compute accurately', () => {
  const subjects = [{ id: 's1', name: 'Linear Algebra', color: 'sage' }];
  const tasks = [
    { id: 't1', subjectId: 's1', title: 'Ch 1', status: 'Done', priority: 'High', notes: '' },
    { id: 't2', subjectId: 's1', title: 'Ch 2', status: 'Needs Review', priority: 'Medium', notes: 'eigenvalues' },
    { id: 't3', subjectId: 's1', title: 'Ch 3', status: 'In Progress', priority: 'High', notes: '' },
    { id: 't4', subjectId: 's1', title: 'Ch 4', status: 'Not Started', priority: 'Low', notes: '' },
  ];

  const future = computeMilestoneStatus(
    { id: 'm1', title: 'Final Exam', targetDate: '2026-12-23', subjectId: 's1', color: 'sage' },
    '2026-12-09',
    subjects,
    tasks,
  );
  assert.equal(future.badgeText, 'D-14');
  assert.equal(future.daysRemaining, 14);
  assert.equal(future.completedTasks, 1);
  assert.equal(future.totalTasks, 4);
  assert.equal(future.progressPercent, 25);

  const todayMs = computeMilestoneStatus(
    { id: 'm2', title: 'Launch', targetDate: '2026-12-09', subjectId: null, color: 'peach' },
    '2026-12-09',
    subjects,
    tasks,
  );
  assert.equal(todayMs.badgeText, 'Today');
  assert.equal(todayMs.state, 'today');

  const passedMs = computeMilestoneStatus(
    { id: 'm3', title: 'Quiz 1', targetDate: '2026-12-01', subjectId: null, color: 'gray' },
    '2026-12-09',
    subjects,
    tasks,
  );
  assert.equal(passedMs.badgeText, 'Passed');
  assert.equal(passedMs.state, 'passed');

  const sorted = sortMilestones([
    { id: 'p', title: 'Past', targetDate: '2026-12-01' },
    { id: 'f2', title: 'Later', targetDate: '2026-12-25' },
    { id: 'f1', title: 'Today', targetDate: '2026-12-09' },
  ], '2026-12-09');
  assert.deepEqual(sorted.map(m => m.id), ['f1', 'f2', 'p']);

  assert.deepEqual(kanbanStatuses, ['Not Started', 'In Progress', 'Needs Review', 'Done']);
  const grouped = groupTasksByStatus(tasks, {}, 's1');
  assert.equal(grouped.columns.get('Not Started').length, 1);
  assert.equal(grouped.columns.get('In Progress').length, 1);
  assert.equal(grouped.columns.get('Needs Review').length, 1);
  assert.equal(grouped.columns.get('Done').length, 1);
});

test('starter templates and subject-to-template derivation produce valid relative task offsets', () => {
  const starters = starterTemplates();
  assert.equal(starters.length, 2);
  assert.deepEqual(starters.map(t => t.name), ['University Course', 'Personal Project']);
  assert.ok(starters.every(t => t.defaultNotes.length > 20 && t.defaultTasks.length >= 3));

  const derived = deriveTemplateFromSubject(
    { id: 's1', name: 'Organic Chemistry', icon: 'flask', notes: '# Lab Safety\n- Wear goggles', createdAt: '2026-12-09T09:00:00Z' },
    [
      { id: 'a', subjectId: 's1', title: 'Read chapter 1', priority: 'High', estimatedMinutes: 45, startDate: '2026-12-10', deadline: '2026-12-12' },
      { id: 'b', subjectId: 's1', title: 'Lab report 1', priority: 'Medium', estimatedMinutes: 90, startDate: '2026-12-12', deadline: '2026-12-17' },
    ],
  );
  assert.equal(derived.name, 'Organic Chemistry Template');
  assert.equal(derived.icon, 'flask');
  assert.equal(derived.defaultNotes, '# Lab Safety\n- Wear goggles');
  assert.deepEqual(derived.defaultTasks, [
    { title: 'Read chapter 1', priority: 'High', estimatedMinutes: 45, offsetDaysFromStart: 2 },
    { title: 'Lab report 1', priority: 'Medium', estimatedMinutes: 90, offsetDaysFromStart: 7 },
  ]);
});

test('UI view renderers produce valid markup for Hourly Schedule, Kanban Board, Milestones, and Templates without runtime errors', async t => {
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      querySelector: () => ({ addEventListener() {}, open: false }),
      querySelectorAll: () => [],
    },
  });
  t.after(() => prevDoc ? Object.defineProperty(globalThis, 'document', prevDoc) : delete globalThis.document);

  const { scheduleView } = await import('../public/js/schedule.js');
  const { kanbanBoard, taskViewSwitcher } = await import('../public/js/kanban.js');
  const { milestonesWidget } = await import('../public/js/milestones.js');
  const { todayPage } = await import('../public/js/today.js');
  const { allTasks, dashboard, subjectPage } = await import('../public/js/views.js');
  const { dateKey } = await import('../public/js/ui.js');

  const today = dateKey();
  const sampleWorkspace = {
    subjects: [
      { id: 's1', name: 'Linear Algebra', icon: 'book-open', color: 'sage', description: 'Vectors & matrices', notes: '# Eigenvalues' },
    ],
    tasks: [
      { id: 't1', subjectId: 's1', title: 'Solve problem set 3', status: 'Needs Review', priority: 'High', startDate: today, deadline: today, estimatedMinutes: 90, notes: '', tags: ['math'], subtasks: [] },
      { id: 't2', subjectId: 's1', title: 'Read chapter 4', status: 'Not Started', priority: 'Medium', startDate: today, deadline: today, estimatedMinutes: 60, notes: '', tags: [], subtasks: [] },
    ],
    resources: [],
    inbox: [],
    dailyPlans: {
      [today]: {
        topThreeTaskIds: ['t1'],
        timeBlocks: [
          { id: 'tb1', taskId: 't1', title: 'Solve problem set 3', subjectId: 's1', startHour: 9.5, durationMinutes: 90 },
        ],
      },
    },
    milestones: [
      { id: 'm1', title: 'Midterm Exam', targetDate: today, subjectId: 's1', color: 'sage' },
    ],
    templates: starterTemplates(),
    reviewQueue: [],
    studySessions: [],
    roadmapOrder: [],
    settings: { theme: 'light', dailyCapacityMinutes: 240, studyGoals: { dailyMinutes: 120, weeklyMinutes: 720 } },
  };

  // Hourly Schedule renders 06:00 to 23:00 slots, timeBlock at 09:30, unscheduled t2, and live current-time line
  const schedHtml = scheduleView(sampleWorkspace, { scheduleDate: today });
  assert.ok(schedHtml.includes('06:00'));
  assert.ok(schedHtml.includes('23:00'));
  assert.ok(schedHtml.includes('data-slot-hour="9.5"'));
  assert.ok(schedHtml.includes('09:30 – 11:00'));
  assert.ok(schedHtml.includes('Read chapter 4'));
  assert.ok(schedHtml.includes('id="schedule-now-line"'));

  // Today page switches cleanly between overview and schedule
  assert.ok(todayPage(sampleWorkspace, { todayTab: 'overview' }).includes('Hourly Schedule'));
  assert.ok(todayPage(sampleWorkspace, { todayTab: 'schedule' }).includes('id="schedule-canvas"'));

  // Kanban board renders all 4 columns including Needs Review
  const kanbanHtml = kanbanBoard(sampleWorkspace, {});
  for (const col of ['Not Started', 'In Progress', 'Needs Review', 'Done']) {
    assert.ok(kanbanHtml.includes('data-kanban-column="' + col + '"'));
  }
  assert.ok(taskViewSwitcher('kanban', 'global').includes('Kanban'));

  // Milestones widget renders Today countdown and linked subject progress bar
  const msHtml = milestonesWidget(sampleWorkspace);
  assert.ok(msHtml.includes('Midterm Exam'));
  assert.ok(msHtml.includes('Today'));
  assert.ok(msHtml.includes('0%'));

  // Dashboard, All Tasks (List/Roadmap/Kanban), and Subject Page render cleanly
  const dashHtml = dashboard(sampleWorkspace);
  assert.ok(dashHtml.includes('Upcoming Milestones'));
  assert.ok(dashHtml.includes('data-action="open-templates"'));
  assert.ok(allTasks(sampleWorkspace, { search: '', status: '', priority: '' }, { globalTaskView: 'kanban' }).includes('kanban-board'));
  assert.ok(allTasks(sampleWorkspace, { search: '', status: '', priority: '' }, { globalTaskView: 'roadmap' }).includes('roadmap-tools'));
  const subHtml = subjectPage(sampleWorkspace, sampleWorkspace.subjects[0], 'tasks', { search: '', status: '', priority: '' }, null, { subjectTaskView: 'kanban' });
  assert.ok(subHtml.includes('Save as Template'));
  assert.ok(subHtml.includes('kanban-board'));
  assert.ok(subHtml.includes('Add Cover'));
  assert.ok(subHtml.includes('Lv. 1'));
});

test('Subject XP & Leveling formulas, theme presets, font families, and cover helpers compute deterministically', async () => {
  const {
    computeSubjectXP, computeWorkspaceXP, coverGradients, fontFamilies,
    isPresetCover, isUploadedCover, levelFromXP, presetForLegacyTheme,
    themeModeForPreset, themePresets,
  } = await import('../public/js/theme-xp-model.js');

  assert.deepEqual(themePresets, ['warm-paper', 'notion-dark', 'nord', 'forest']);
  assert.deepEqual(fontFamilies, ['sans', 'serif', 'mono']);
  assert.equal(Object.keys(coverGradients).length, 6);
  assert.equal(isPresetCover('gradient:sage-mist'), true);
  assert.equal(isPresetCover('gradient:unknown'), false);
  assert.equal(isUploadedCover('10d96c4d-457f-4ba2-ab44-3f274a8045de'), true);
  assert.equal(isUploadedCover('../escape.png'), false);
  assert.equal(themeModeForPreset('warm-paper'), 'light');
  assert.equal(themeModeForPreset('nord'), 'dark');
  assert.equal(presetForLegacyTheme('dark'), 'notion-dark');

  assert.equal(levelFromXP(0).level, 1);
  assert.equal(levelFromXP(49).level, 1);
  assert.equal(levelFromXP(49).xpRemaining, 1);
  assert.equal(levelFromXP(50).level, 2);
  assert.equal(levelFromXP(50).xpIntoLevel, 0);
  assert.equal(levelFromXP(50).xpForNextLevel, 150);
  assert.equal(levelFromXP(200).level, 3);
  assert.equal(levelFromXP(450).level, 4);

  const xpData = {
    subjects: [
      { id: 's1', name: 'Linear Algebra', color: 'sage' },
      { id: 's2', name: 'Design Theory', color: 'lavender' },
    ],
    studySessions: [
      { id: 'st1', subjectId: 's1', durationMinutes: 60 }, // 120 XP
      { id: 'st2', subjectId: 's1', durationMinutes: 30 }, // 60 XP
      { id: 'st3', subjectId: 's2', durationMinutes: 25 }, // 50 XP
    ],
    tasks: [
      {
        id: 't1', subjectId: 's1', status: 'Done', // 25 XP
        subtasks: [{ id: 'a', done: true }, { id: 'b', done: true }, { id: 'c', done: false }], // 10 XP
      },
      {
        id: 't2', subjectId: 's1', status: 'In Progress', // 0 task XP
        subtasks: [{ id: 'd', done: true }], // 5 XP
      },
      { id: 't3', subjectId: 's2', status: 'Done', subtasks: [] }, // 25 XP
    ],
  };

  const s1 = computeSubjectXP('s1', xpData);
  assert.equal(s1.focusMinutes, 90);
  assert.equal(s1.focusXP, 180);
  assert.equal(s1.completedTasks, 1);
  assert.equal(s1.taskXP, 25);
  assert.equal(s1.completedSubtasks, 3);
  assert.equal(s1.subtaskXP, 15);
  assert.equal(s1.totalXP, 220);
  assert.equal(s1.level, 3); // floor(sqrt(220/50)) + 1 = 3
  assert.equal(s1.xpIntoLevel, 20);
  assert.equal(s1.xpForNextLevel, 250);

  const ws = computeWorkspaceXP(xpData);
  assert.equal(ws.totalXP, 295); // 220 + 75
  assert.equal(ws.level, 3);
  assert.deepEqual(ws.bySubject.map(item => item.subject.id), ['s1', 's2']);
});

