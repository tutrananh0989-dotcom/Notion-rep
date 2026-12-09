import { addDays, dayDiff } from './planner.js';
import { sequenceTasks } from './roadmap-order.js';

export const kanbanStatuses = ['Not Started', 'In Progress', 'Needs Review', 'Done'];
export const scheduleStartHour = 6;
export const scheduleEndHour = 24;
export const scheduleLastSlotHour = 23.5;

export function starterTemplates() {
  return [
    {
      id: 'starter-university-course',
      name: 'University Course',
      icon: 'graduation',
      defaultNotes: [
        '# Course Overview & Syllabus',
        '',
        '## Learning Objectives',
        '- Master core theoretical concepts and weekly problem sets',
        '- Maintain active recall flashcards after each lecture',
        '',
        '## Weekly Lecture Notes',
        '### Week 1 — Foundations',
        '- Key definitions, theorems, and examples',
        '',
        '## Active Recall Prompts',
        'Q: What is the central concept introduced in Week 1?',
        'A: Summarize the core principle and one example in your own words.',
      ].join('\n'),
      defaultTasks: [
        { title: 'Review syllabus & map key exam dates', priority: 'High', estimatedMinutes: 30, offsetDaysFromStart: 1 },
        { title: 'Organize lecture notes & reading materials', priority: 'Medium', estimatedMinutes: 45, offsetDaysFromStart: 3 },
        { title: 'Complete Week 1 problem set & recall cards', priority: 'High', estimatedMinutes: 90, offsetDaysFromStart: 7 },
        { title: 'Mid-module synthesis & practice exam questions', priority: 'Medium', estimatedMinutes: 120, offsetDaysFromStart: 14 },
      ],
    },
    {
      id: 'starter-personal-project',
      name: 'Personal Project',
      icon: 'code-xml',
      defaultNotes: [
        '# Project Brief & Architecture',
        '',
        '## Goal & Scope',
        '- Problem statement and target outcome',
        '- MVP definition of done',
        '',
        '## Technical & Design Decisions',
        '- Core architecture, data model, and milestones',
        '',
        '## Launch Checklist & Retrospective',
        '- Edge-case verification and lessons learned',
      ].join('\n'),
      defaultTasks: [
        { title: 'Define MVP scope & technical architecture', priority: 'High', estimatedMinutes: 60, offsetDaysFromStart: 1 },
        { title: 'Build core prototype & primary workflow', priority: 'High', estimatedMinutes: 180, offsetDaysFromStart: 5 },
        { title: 'Test edge cases & refine user interface', priority: 'Medium', estimatedMinutes: 90, offsetDaysFromStart: 10 },
        { title: 'Publish release & write retrospective notes', priority: 'Medium', estimatedMinutes: 60, offsetDaysFromStart: 14 },
      ],
    },
  ];
}

export function deriveTemplateFromSubject(subject, tasks = [], roadmapOrder = []) {
  const ordered = sequenceTasks(
    tasks.filter(task => task.subjectId === subject.id),
    roadmapOrder,
  );
  const dated = ordered
    .map(task => task.startDate || task.deadline)
    .filter(Boolean)
    .sort();
  const anchor = dated[0] || (typeof subject.createdAt === 'string' ? subject.createdAt.slice(0, 10) : '');
  const defaultTasks = ordered.map((task, index) => {
    const target = task.deadline || task.startDate;
    let offsetDaysFromStart = index * 2;
    if (anchor && target && /^\d{4}-\d{2}-\d{2}$/.test(anchor) && /^\d{4}-\d{2}-\d{2}$/.test(target)) {
      offsetDaysFromStart = Math.max(0, Math.min(3650, dayDiff(anchor, target)));
    }
    return {
      title: task.title,
      priority: task.priority || 'Medium',
      estimatedMinutes: task.estimatedMinutes ?? null,
      offsetDaysFromStart,
    };
  });
  return {
    name: (subject.name + ' Template').slice(0, 100),
    icon: subject.icon || 'book-open',
    defaultNotes: subject.notes || '',
    defaultTasks,
  };
}

export function isValidStartHour(value) {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value * 2) &&
    value >= 0 &&
    value <= 23.5;
}

export function formatHourLabel(hour) {
  const totalMinutes = Math.round(hour * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

export function formatBlockRange(startHour, durationMinutes) {
  const endHour = startHour + durationMinutes / 60;
  return formatHourLabel(startHour) + ' – ' + formatHourLabel(endHour);
}

export function clampTimeBlock(startHour, durationMinutes, minHour = scheduleStartHour, maxHour = scheduleEndHour) {
  const snappedStart = Math.max(minHour, Math.min(maxHour - 0.5, Math.round(startHour * 2) / 2));
  const maxDuration = Math.max(30, Math.round((maxHour - snappedStart) * 60));
  const clampedDuration = Math.max(15, Math.min(maxDuration, Math.round(durationMinutes)));
  return { startHour: snappedStart, durationMinutes: clampedDuration };
}

export function nextAvailableSlot(blocks = [], durationMinutes = 60, referenceHour = 9) {
  const base = Math.max(scheduleStartHour, Math.min(23, Math.ceil(referenceHour * 2) / 2));
  const sorted = [...blocks].sort((a, b) => a.startHour - b.startHour);
  const candidates = [];
  for (let h = base; h <= scheduleLastSlotHour; h += 0.5) candidates.push(h);
  for (let h = scheduleStartHour; h < base; h += 0.5) candidates.push(h);
  for (const slot of candidates) {
    const end = slot + Math.min(durationMinutes, (scheduleEndHour - slot) * 60) / 60;
    const overlaps = sorted.some(b => {
      const bEnd = b.startHour + b.durationMinutes / 60;
      return slot < bEnd && end > b.startHour;
    });
    if (!overlaps) return slot;
  }
  return base;
}

export function layoutTimeBlocks(blocks = [], minHour = scheduleStartHour, maxHour = scheduleEndHour) {
  const totalHours = maxHour - minHour;
  const visible = [...blocks]
    .filter(block => block.startHour + block.durationMinutes / 60 > minHour && block.startHour < maxHour)
    .sort((a, b) => a.startHour - b.startHour || b.durationMinutes - a.durationMinutes);

  const clusters = [];
  let currentCluster = [];
  let clusterEnd = -Infinity;

  for (const block of visible) {
    const end = block.startHour + block.durationMinutes / 60;
    if (currentCluster.length && block.startHour >= clusterEnd) {
      clusters.push(currentCluster);
      currentCluster = [];
      clusterEnd = -Infinity;
    }
    currentCluster.push(block);
    clusterEnd = Math.max(clusterEnd, end);
  }
  if (currentCluster.length) clusters.push(currentCluster);

  const positioned = [];
  for (const cluster of clusters) {
    const columns = [];
    const assignments = new Map();
    for (const block of cluster) {
      const end = block.startHour + block.durationMinutes / 60;
      let placedCol = columns.findIndex(colEnd => colEnd <= block.startHour);
      if (placedCol === -1) {
        placedCol = columns.length;
        columns.push(end);
      } else {
        columns[placedCol] = end;
      }
      assignments.set(block.id, placedCol);
    }
    const totalCols = Math.max(1, columns.length);
    for (const block of cluster) {
      const clippedStart = Math.max(minHour, block.startHour);
      const clippedEnd = Math.min(maxHour, block.startHour + block.durationMinutes / 60);
      const topPct = ((clippedStart - minHour) / totalHours) * 100;
      const heightPct = Math.max(1.5, ((clippedEnd - clippedStart) / totalHours) * 100);
      positioned.push({
        block,
        col: assignments.get(block.id) ?? 0,
        totalCols,
        topPct,
        heightPct,
      });
    }
  }
  return positioned;
}

export function unscheduledTasksForDay(data, date) {
  const blocks = data.dailyPlans?.[date]?.timeBlocks ?? [];
  const scheduledTaskIds = new Set(blocks.map(block => block.taskId).filter(Boolean));
  const pinnedIds = new Set(data.dailyPlans?.[date]?.topThreeTaskIds ?? []);
  const tomorrow = addDays(date, 1);
  const active = (data.tasks ?? []).filter(task => task.status !== 'Done' && !scheduledTaskIds.has(task.id));

  const isForDay = task =>
    pinnedIds.has(task.id) ||
    (task.deadline && task.deadline <= tomorrow) ||
    task.startDate === date ||
    (task.startDate && task.deadline && task.startDate <= date && date <= task.deadline) ||
    task.status === 'In Progress' ||
    task.status === 'Needs Review';

  const priorityRank = { High: 0, Medium: 1, Low: 2 };
  const sortTasks = list => [...list].sort((a, b) =>
    Number(pinnedIds.has(b.id)) - Number(pinnedIds.has(a.id)) ||
    (a.deadline || '\uffff').localeCompare(b.deadline || '\uffff') ||
    (priorityRank[a.priority] ?? 1) - (priorityRank[b.priority] ?? 1) ||
    a.title.localeCompare(b.title));

  return {
    scheduledTaskIds,
    todayUnscheduled: sortTasks(active.filter(isForDay)),
    otherUnscheduled: sortTasks(active.filter(task => !isForDay(task))),
  };
}

export function computeMilestoneStatus(milestone, today, subjects = [], tasks = []) {
  const daysRemaining = dayDiff(today, milestone.targetDate);
  let badgeText;
  let state;
  if (daysRemaining > 0) {
    badgeText = 'D-' + daysRemaining;
    state = daysRemaining <= 3 ? 'urgent' : daysRemaining <= 7 ? 'soon' : 'upcoming';
  } else if (daysRemaining === 0) {
    badgeText = 'Today';
    state = 'today';
  } else {
    badgeText = 'Passed';
    state = 'passed';
  }
  const subject = milestone.subjectId ? subjects.find(item => item.id === milestone.subjectId) || null : null;
  let totalTasks = 0;
  let completedTasks = 0;
  let progressPercent = 0;
  if (subject) {
    const subjectTasks = tasks.filter(task => task.subjectId === subject.id);
    totalTasks = subjectTasks.length;
    completedTasks = subjectTasks.filter(task => task.status === 'Done').length;
    progressPercent = totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0;
  }
  return {
    daysRemaining,
    badgeText,
    state,
    subject,
    totalTasks,
    completedTasks,
    progressPercent,
  };
}

export function sortMilestones(milestones = [], today) {
  return [...milestones].sort((a, b) => {
    const aPassed = a.targetDate < today;
    const bPassed = b.targetDate < today;
    if (aPassed !== bPassed) return aPassed ? 1 : -1;
    if (!aPassed) return a.targetDate.localeCompare(b.targetDate) || a.title.localeCompare(b.title);
    return b.targetDate.localeCompare(a.targetDate) || a.title.localeCompare(b.title);
  });
}

export function groupTasksByStatus(tasks = [], filters = {}, subjectId = '', roadmapOrder = []) {
  const scoped = tasks.filter(task => !subjectId || task.subjectId === subjectId);
  const search = (filters.search || '').trim().toLowerCase();
  const filtered = sequenceTasks(scoped, roadmapOrder).filter(task =>
    (!filters.priority || task.priority === filters.priority) &&
    (!search || (task.title + '\n' + (task.notes || '')).toLowerCase().includes(search)));
  const columns = new Map(kanbanStatuses.map(status => [status, []]));
  for (const task of filtered) {
    const bucket = columns.has(task.status) ? task.status : 'Not Started';
    columns.get(bucket).push(task);
  }
  return { totalScoped: scoped.length, totalFiltered: filtered.length, columns };
}
