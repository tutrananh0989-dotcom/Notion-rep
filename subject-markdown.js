import { sequenceTasks } from './public/js/roadmap-order.js';

function inline(text) {
  return text.replace(/[\r\n\t]+/g, ' ').replace(/([\\`*_\[\]<>|~])/g, '\\$1');
}

function tags(item) {
  return item.tags.length ? 'Tags: ' + item.tags.map(inline).join(', ') : '';
}

export function exportSubjectMarkdown(subject, workspace) {
  const tasks = sequenceTasks(workspace.tasks.filter(item => item.subjectId === subject.id), workspace.roadmapOrder);
  const completed = tasks.filter(task => task.status === 'Done').length;
  const percent = tasks.length ? Math.round(completed * 100 / tasks.length) : 0;
  const lines = ['# ' + inline(subject.name), '', inline(subject.description) || 'No description.', '',
    'Exported: ' + new Date().toISOString(), '',
    'Completion: ' + completed + ' of ' + tasks.length + ' tasks (' + percent + '%)', '',
    '## Notes', '', subject.notes || 'No notes.', '', '## Tasks & Roadmap'];
  for (const status of ['In Progress', 'Needs Review', 'Not Started', 'Done']) {
    lines.push('', '### ' + status, '');
    const group = tasks.filter(task => task.status === status);
    if (!group.length) lines.push('No tasks.');
    for (const task of group) {
      const details = ['Priority: ' + task.priority, task.startDate && 'Start: ' + task.startDate,
        task.deadline && 'Deadline: ' + task.deadline, tags(task)].filter(Boolean);
      lines.push('- [' + (status === 'Done' ? 'x' : ' ') + '] ' + inline(task.title) + ' — ' + details.join(' · '));
      for (const sub of task.subtasks) lines.push('  - [' + (sub.done ? 'x' : ' ') + '] ' + inline(sub.title));
    }
  }
  const resources = workspace.resources.filter(item => item.subjectId === subject.id);
  lines.push('', '## Materials & Links');
  for (const type of ['link', 'file']) {
    lines.push('', type === 'link' ? '### Links' : '### Local files', '');
    const group = resources.filter(item => item.type === type);
    if (!group.length) lines.push(type === 'link' ? 'No links.' : 'No local files.');
    for (const item of group) {
      const label = type === 'link'
        ? '[' + inline(item.title) + '](' + item.url.replace(/[()]/g, ch => ch === '(' ? '%28' : '%29') + ')'
        : inline(item.originalName);
      lines.push('- ' + label + ' — ' + [item.readingStatus, tags(item)].filter(Boolean).join(' · '));
    }
  }
  const sessions = workspace.studySessions.filter(item => item.subjectId === subject.id);
  const minutes = sessions.reduce((sum, item) => sum + item.durationMinutes, 0);
  lines.push('', '## Study Time Summary', '', '- Logged focus minutes: ' + minutes, '- Sessions: ' + sessions.length, '');
  let slug = subject.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'subject';
  if (/^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(slug)) slug = 'subject-' + slug;
  return { filename: slug + '.md', markdown: lines.join('\n') };
}
