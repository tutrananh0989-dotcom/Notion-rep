export const themePresets = ['warm-paper', 'notion-dark', 'nord', 'forest'];
export const fontFamilies = ['sans', 'serif', 'mono'];

export const themePresetMeta = {
  'warm-paper': {
    id: 'warm-paper',
    label: 'Warm Paper',
    description: 'Warm off-white editorial paper',
    mode: 'light',
    swatches: ['#fbfaf7', '#f5f4ee', '#40533b', '#e8eddf'],
  },
  'notion-dark': {
    id: 'notion-dark',
    label: 'Notion Dark',
    description: 'Refined charcoal dark workspace',
    mode: 'dark',
    swatches: ['#191919', '#202020', '#9ec594', '#2f3530'],
  },
  nord: {
    id: 'nord',
    label: 'Nord',
    description: 'Cool arctic slate-blue palette',
    mode: 'dark',
    swatches: ['#2e3440', '#3b4252', '#88c0d0', '#434c5e'],
  },
  forest: {
    id: 'forest',
    label: 'Forest',
    description: 'Calm deep pine green palette',
    mode: 'dark',
    swatches: ['#151d19', '#1c2621', '#95c29e', '#26382d'],
  },
};

export const fontFamilyMeta = {
  sans: { id: 'sans', label: 'Sans', sample: 'Aa', hint: 'Inter / system sans' },
  serif: { id: 'serif', label: 'Serif', sample: 'Aa', hint: 'Editorial Notion serif' },
  mono: { id: 'mono', label: 'Mono', sample: 'Aa', hint: 'Clean monospace' },
};

export const coverGradients = {
  'gradient:warm-dawn': {
    id: 'gradient:warm-dawn',
    label: 'Warm Dawn',
    css: 'linear-gradient(125deg, #f3e2cf 0%, #ead5c0 46%, #d9c4b0 100%)',
  },
  'gradient:sage-mist': {
    id: 'gradient:sage-mist',
    label: 'Sage Mist',
    css: 'linear-gradient(125deg, #dce8d4 0%, #c4d7bd 52%, #a3bc9c 100%)',
  },
  'gradient:lavender-dusk': {
    id: 'gradient:lavender-dusk',
    label: 'Lavender Dusk',
    css: 'linear-gradient(125deg, #e7dff0 0%, #d4c4e4 52%, #b59fca 100%)',
  },
  'gradient:nordic-sky': {
    id: 'gradient:nordic-sky',
    label: 'Nordic Sky',
    css: 'linear-gradient(125deg, #d7e7f1 0%, #b7d2e4 50%, #8fb1c9 100%)',
  },
  'gradient:rose-clay': {
    id: 'gradient:rose-clay',
    label: 'Rose Clay',
    css: 'linear-gradient(125deg, #f1dde2 0%, #e1c0ca 52%, #c99aa8 100%)',
  },
  'gradient:deep-pine': {
    id: 'gradient:deep-pine',
    label: 'Deep Pine',
    css: 'linear-gradient(125deg, #2b3f35 0%, #3a5648 52%, #527362 100%)',
  },
};

const uploadedCoverPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function isPresetCover(value) {
  return typeof value === 'string' && Object.hasOwn(coverGradients, value);
}

export function isUploadedCover(value) {
  return typeof value === 'string' && uploadedCoverPattern.test(value);
}

export function coverGradientCss(value) {
  return isPresetCover(value) ? coverGradients[value].css : '';
}

export function isDarkThemePreset(preset) {
  return (themePresetMeta[preset]?.mode ?? 'light') === 'dark';
}

export function themeModeForPreset(preset) {
  return isDarkThemePreset(preset) ? 'dark' : 'light';
}

export function presetForLegacyTheme(theme) {
  return theme === 'dark' ? 'notion-dark' : 'warm-paper';
}

// Deterministic Subject & Workspace XP / Leveling
export const XP_PER_FOCUS_MINUTE = 2;
export const XP_PER_COMPLETED_TASK = 25;
export const XP_PER_COMPLETED_SUBTASK = 5;
export const XP_LEVEL_BASE = 50;

export function levelFromXP(totalXP) {
  const safeXP = Math.max(0, Math.floor(Number(totalXP) || 0));
  const level = Math.floor(Math.sqrt(safeXP / XP_LEVEL_BASE)) + 1;
  const currentLevelXP = XP_LEVEL_BASE * (level - 1) * (level - 1);
  const nextLevelXP = XP_LEVEL_BASE * level * level;
  const xpIntoLevel = safeXP - currentLevelXP;
  const xpForNextLevel = nextLevelXP - currentLevelXP;
  const xpRemaining = nextLevelXP - safeXP;
  const progressPercent = xpForNextLevel > 0
    ? Math.min(100, Math.round((xpIntoLevel / xpForNextLevel) * 100))
    : 100;
  return {
    totalXP: safeXP,
    level,
    currentLevelXP,
    nextLevelXP,
    xpIntoLevel,
    xpForNextLevel,
    xpRemaining,
    progressPercent,
  };
}

export function computeSubjectXP(subjectId, data = {}) {
  const sessions = (data.studySessions ?? []).filter(item => item.subjectId === subjectId);
  const tasks = (data.tasks ?? []).filter(item => item.subjectId === subjectId);
  const focusMinutes = sessions.reduce((sum, item) => sum + (Number(item.durationMinutes) || 0), 0);
  const completedTasks = tasks.filter(item => item.status === 'Done').length;
  let completedSubtasks = 0;
  for (const task of tasks) {
    if (Array.isArray(task.subtasks)) {
      completedSubtasks += task.subtasks.filter(sub => sub?.done).length;
    }
  }
  const focusXP = focusMinutes * XP_PER_FOCUS_MINUTE;
  const taskXP = completedTasks * XP_PER_COMPLETED_TASK;
  const subtaskXP = completedSubtasks * XP_PER_COMPLETED_SUBTASK;
  const totalXP = focusXP + taskXP + subtaskXP;
  return {
    subjectId,
    focusMinutes,
    completedTasks,
    completedSubtasks,
    focusXP,
    taskXP,
    subtaskXP,
    ...levelFromXP(totalXP),
  };
}

export function computeWorkspaceXP(data = {}) {
  const subjects = data.subjects ?? [];
  const allSessions = data.studySessions ?? [];
  const allTasks = data.tasks ?? [];
  const focusMinutes = allSessions.reduce((sum, item) => sum + (Number(item.durationMinutes) || 0), 0);
  const completedTasks = allTasks.filter(item => item.status === 'Done').length;
  let completedSubtasks = 0;
  for (const task of allTasks) {
    if (Array.isArray(task.subtasks)) {
      completedSubtasks += task.subtasks.filter(sub => sub?.done).length;
    }
  }
  const focusXP = focusMinutes * XP_PER_FOCUS_MINUTE;
  const taskXP = completedTasks * XP_PER_COMPLETED_TASK;
  const subtaskXP = completedSubtasks * XP_PER_COMPLETED_SUBTASK;
  const totalXP = focusXP + taskXP + subtaskXP;
  const bySubject = subjects
    .map(subject => ({ subject, ...computeSubjectXP(subject.id, data) }))
    .sort((a, b) => b.totalXP - a.totalXP || a.subject.name.localeCompare(b.subject.name));

  return {
    focusMinutes,
    completedTasks,
    completedSubtasks,
    focusXP,
    taskXP,
    subtaskXP,
    ...levelFromXP(totalXP),
    bySubject,
  };
}
