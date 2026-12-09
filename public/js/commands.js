import { html, icon, refreshIcons, subjectUrl } from './ui.js';
import { t } from './i18n.js';

const viewEntries = [
  ['nav.dashboard', '#/', 'layout-dashboard'], ['nav.today', '#/today', 'calendar-check'],
  ['nav.todaySchedule', '#/today/schedule', 'calendar-clock'],
  ['nav.tasks', '#/tasks', 'list-todo'], ['nav.roadmap', '#/roadmap', 'route'],
  ['nav.focus', '#/focus', 'timer'], ['nav.review', '#/review', 'brain'],
  ['nav.analytics', '#/analytics', 'chart-no-axes-column'],
  ['nav.settings', '#/settings', 'settings'], ['nav.inbox', '#/inbox', 'inbox'], ['nav.tags', '#/tags', 'tag'],
  ['nav.trash', '#/trash', 'trash-2'],
];

export function setupCommands({ getData, quickCommand, choose }) {
  const dialog = document.querySelector('#command-palette');
  const input = dialog.querySelector('input');
  const list = dialog.querySelector('ul');
  const trigger = document.querySelector('#command-trigger');
  trigger.querySelector('kbd').textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  let matches = [];
  let selected = 0;

  function search() {
    const data = getData();
    const names = new Map(data.subjects.map(item => [item.id, item.name]));
    const commands = [
      ...viewEntries.map(([key, href, glyph]) => ({ label: t(key), href, glyph, detail: t('commands.detailView') })),
      quickCommand(),
      ...data.subjects.map(item => ({ label: item.name, href: subjectUrl(item.id), glyph: 'book-open', detail: t('commands.detailSubject') })),
      ...data.tasks.map(item => ({ label: item.title, href: '#/tasks/' + item.id, glyph: 'list-todo',
        detail: t('commands.detailTask', { subject: names.get(item.subjectId) }), keywords: item.notes })),
      ...data.resources.map(item => ({ label: item.title, href: subjectUrl(item.subjectId, 'materials') + '/' + item.id,
        glyph: 'paperclip', detail: t('commands.detailMaterial', { subject: names.get(item.subjectId) }), keywords: [item.originalName, item.category, item.url].join(' ') })),
    ];
    const query = input.value.trim().toLowerCase();
    const words = query.split(/\s+/);
    matches = commands.filter(item => {
      const text = [item.label, item.detail, item.keywords].join(' ').toLowerCase();
      return words.every(word => text.includes(word));
    });
    if (query) {
      const rank = item => {
        const label = item.label.toLowerCase();
        if (label === query) return 0;
        if (label.startsWith(query)) return 1;
        return words.every(word => label.includes(word)) ? 2 : 3;
      };
      matches.sort((a, b) => rank(a) - rank(b));
    }
    selected = 0;
    list.innerHTML = matches.map((item, index) => '<li role="option" aria-selected="false" id="command-option-' +
      index + '" data-index="' + index + '">' + icon(item.glyph) + '<div><strong>' + html(item.label) +
      '</strong><small>' + html(item.detail) + '</small></div></li>').join('');
    dialog.querySelector('#command-empty').hidden = Boolean(matches.length);
    list.scrollTop = 0;
    highlight(0);
    refreshIcons();
  }

  function highlight(index) {
    list.children[selected]?.setAttribute('aria-selected', 'false');
    selected = index;
    const row = list.children[index];
    if (!row) return input.removeAttribute('aria-activedescendant');
    row.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', row.id);
    row.scrollIntoView({ block: 'nearest' });
  }

  function run(index) {
    if (!matches[index]) return;
    dialog.close();
    choose(matches[index]);
  }

  function open() {
    if (!getData()) return;
    if (dialog.open) return dialog.close();
    input.value = '';
    dialog.showModal();
    search();
    input.focus();
  }

  trigger.addEventListener('click', open);
  dialog.querySelector('#command-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) return dialog.close();
    const row = event.target.closest('[role="option"]');
    if (row) run(Number(row.dataset.index));
  });
  input.addEventListener('input', search);
  input.addEventListener('keydown', event => {
    if (event.isComposing || !matches.length) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      run(selected);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      highlight((selected + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
    }
  });
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (!event.repeat) open();
    }
  });
}
