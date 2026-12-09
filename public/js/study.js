import { getLanguage } from './i18n.js';

export const methods = {
  pomodoro: { label: 'Pomodoro', focus: 25, break: 5, longBreak: 15 },
  '52-17': { label: '52 / 17', focus: 52, break: 17 },
  ultradian: { label: 'Ultradian 90 / 20', focus: 90, break: 20 },
  flowtime: { label: 'Flowtime / Stopwatch' },
  custom: { label: 'Custom' },
};

export const minuteMs = 60000;
export const dayMs = 86400000;

export function youtubeId(value) {
  if (typeof value !== 'string') return '';
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return '';
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return '';
  const [, path, id] = url.pathname.split('/');
  let video;
  if (url.hostname === 'youtu.be') video = path;
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
    if (path === 'watch') video = url.searchParams.get('v');
    if (['embed', 'shorts', 'live'].includes(path)) video = id;
  }
  return /^[\w-]{11}$/.test(video ?? '') ? video : '';
}

export function durationLabel(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const h = getLanguage() === 'vi' ? 'g' : 'h';
  const m = getLanguage() === 'vi' ? 'p' : 'm';
  return hours ? hours + h + (rest ? ' ' + rest + m : '') : rest + m;
}

export function studyDate(timestamp = Date.now()) {
  const date = new Date(timestamp);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part, index) =>
    String(part).padStart(index ? 2 : 4, '0')).join('-');
}

export const breakPrompts = [
  {
    id: 'eye-rest',
    icon: 'eye',
    category: 'Eye Reset',
    title: '20-20-20 Eye Rest',
    description: 'Look at something 20 feet away for 20 seconds to relax eye strain and reset visual focus.',
  },
  {
    id: 'hydrate',
    icon: 'droplets',
    category: 'Hydration',
    title: 'Hydrate & Refill',
    description: 'Drink a full glass of water and top off your glass or bottle before your next session.',
  },
  {
    id: 'neck-shoulders',
    icon: 'sparkles',
    category: 'Mobility',
    title: 'Neck & Shoulder Stretch',
    description: 'Roll your shoulders back 5 times, then gently tilt each ear toward your shoulder for 15 seconds.',
  },
  {
    id: 'step-away',
    icon: 'coffee',
    category: 'Screen Break',
    title: 'Step Away from the Screen',
    description: 'Stand up, walk to another room or look out a window, and let your mind rest without checking your phone.',
  },
  {
    id: 'box-breathing',
    icon: 'wind',
    category: 'Mental Reset',
    title: 'Box Breathing (4-4-4-4)',
    description: 'Inhale slowly for 4 seconds, hold for 4, exhale for 4, and pause for 4. Repeat 3 calm cycles.',
  },
  {
    id: 'wrist-stretch',
    icon: 'stretch-horizontal',
    category: 'Mobility',
    title: 'Wrist & Forearm Release',
    description: 'Extend one arm forward palm-up, gently ease your fingers back for 15 seconds, then switch hands.',
  },
  {
    id: 'posture',
    icon: 'sun',
    category: 'Body Check',
    title: 'Posture & Jaw Reset',
    description: 'Plant both feet flat on the floor, lengthen your spine, drop your shoulders, and unclench your jaw.',
  },
  {
    id: 'desk-reset',
    icon: 'notebook-pen',
    category: 'Environment',
    title: 'Quick Desk Reset',
    description: 'Close stray tabs or jot down one next step so you return to a calm, clear workspace.',
  },
];
