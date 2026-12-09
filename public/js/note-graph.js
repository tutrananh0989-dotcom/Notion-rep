import { html, subjectUrl } from './ui.js';
import { t } from './i18n.js';
import { knowledgeIndex } from './note-model.js';

export function backlinksFooter(data, subject) {
  const sources = [...(knowledgeIndex(data).backlinks.get(subject.id) ?? [])];
  return '<details class="backlinks"><summary>' + html(t('notes.backlinks')) + ' <span>' + sources.length + '</span></summary>' +
    (sources.length ? '<ul>' + sources.map(s => '<li><a href="' + html(s.href) + '">' + html(s.title) +
      '</a><small>' + html(s.type) + '</small></li>').join('') + '</ul>' : '<p>' + html(t('notes.noBacklinks')) + '</p>') + '</details>';
}

export function showGraph(dialog, data, initialId) {
  const { edges } = knowledgeIndex(data);
  const subjects = data.subjects;
  const radius = Math.max(125, subjects.length * 23);
  const width = 2 * radius + 220, height = 2 * radius + 90;
  const positions = new Map(subjects.map((s, i) => {
    const angle = 2 * Math.PI * i / subjects.length - Math.PI / 2;
    return [s.id, { x: width / 2 + (subjects.length > 1 ? radius * Math.cos(angle) : 0),
      y: height / 2 + (subjects.length > 1 ? radius * Math.sin(angle) : 0) }];
  }));
  dialog.innerHTML = '<header class="dialog-header"><h2 id="knowledge-title">' + html(t('notes.graphTitle')) + '</h2>' +
    '<button type="button" class="button" data-studio-close>' + html(t('common.close')) + '</button></header>' +
    '<div class="graph-legend"><span>' + html(t('common.notes')) + '</span><span>' + html(t('nav.tags')) + '</span></div><div class="graph-scroll">' +
    '<svg class="note-graph" aria-label="' + html(t('notes.graphTitle')) + '" viewBox="0 0 ' + width + ' ' + height +
    '" style="min-width:' + Math.round(width * .73) + 'px">' + edges.map(e => {
      const a = positions.get(e.a), b = positions.get(e.b);
      return '<line data-a="' + html(e.a) + '" data-b="' + html(e.b) + '" class="' + (e.linked ? 'linked' : 'shared') +
        '" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '"><title>' +
        html([e.linked && t('common.notes'), ...e.tags.map(tag => '#' + tag)].filter(Boolean).join(' · ')) + '</title></line>';
    }).join('') + subjects.map(s => {
      const { x, y } = positions.get(s.id);
      const short = s.name.length > 20 ? s.name.slice(0, 19) + '…' : s.name;
      return '<g data-node="' + html(s.id) + '" class="tone-' + html(s.color) + '" role="button" tabindex="0" aria-label="' +
        html(s.name) + '" transform="translate(' + x + ' ' + y + ')"><title>' + html(s.name) + '</title>' +
        '<circle r="12"></circle><text y="32" text-anchor="middle">' + html(short) + '</text></g>';
    }).join('') + '</svg></div><div class="graph-selection" aria-live="polite"></div>';
  const svg = dialog.querySelector('svg');
  function select(id) {
    const subject = subjects.find(s => s.id === id);
    if (!subject) return;
    const neighbors = new Map();
    for (const e of edges) {
      if (e.a === id || e.b === id) neighbors.set(e.a === id ? e.b : e.a, e);
    }
    for (const line of svg.querySelectorAll('line')) line.classList.toggle('is-dim', line.dataset.a !== id && line.dataset.b !== id);
    for (const node of svg.querySelectorAll('g')) {
      const selected = node.dataset.node === id;
      node.setAttribute('aria-pressed', String(selected));
      node.classList.toggle('is-dim', !selected && !neighbors.has(node.dataset.node));
    }
    dialog.querySelector('.graph-selection').innerHTML = '<div><strong>' + html(subject.name) +
      '</strong><p>' + neighbors.size + ' ' + html(t('app.subjects').toLowerCase()) +
      '</p></div><a class="button" data-open-node href="' + subjectUrl(id, 'notes') + '">' + html(t('common.open')) + '</a>';
  }
  function navigate(id) { dialog.close(); location.hash = subjectUrl(id, 'notes'); }
  svg.addEventListener('click', e => { const node = e.target.closest('[data-node]'); if (node) select(node.dataset.node); });
  svg.addEventListener('dblclick', e => { const node = e.target.closest('[data-node]'); if (node) navigate(node.dataset.node); });
  svg.addEventListener('keydown', e => {
    const node = e.target.closest('[data-node]');
    if (!node || ![' ', 'Enter'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Enter') navigate(node.dataset.node);
    else select(node.dataset.node);
  });
  dialog.querySelector('.graph-selection').addEventListener('click', e => { if (e.target.closest('a')) dialog.close(); });
  select(initialId);
  dialog.showModal();
}
