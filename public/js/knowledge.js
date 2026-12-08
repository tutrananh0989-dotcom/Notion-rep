export const readingStatuses = ['To Read', 'In Progress', 'Reviewed'];
export const maxTagLength = 48;

export function normalizeTag(value) {
  return value.trim().replace(/^(?:#\s*)+/, '').toLowerCase();
}

export function capturedUrl(value) {
  const input = value.trim();
  if (!/^(?:https?:\/\/|www\.)\S+$/i.test(input)) return '';
  try {
    const url = new URL(/^www\./i.test(input) ? 'https://' + input : input);
    return url.username || url.password ? '' : url.href;
  } catch {
    return '';
  }
}

export function fileKind(name) {
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  if (!name.includes('.')) return '';
  if (extension === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(extension)) return 'image';
  if (extension === 'txt') return 'text';
  if (extension === 'md') return 'markdown';
  return '';
}
