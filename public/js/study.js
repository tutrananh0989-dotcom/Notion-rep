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
  return hours ? hours + 'h' + (rest ? ' ' + rest + 'm' : '') : rest + 'm';
}

export function studyDate(timestamp = Date.now()) {
  const date = new Date(timestamp);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part, index) =>
    String(part).padStart(index ? 2 : 4, '0')).join('-');
}
