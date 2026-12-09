import { html, icon, refreshIcons, subjectUrl } from './ui.js';

const views = [
  ['Dashboard', '#/', 'layout-dashboard'], ['Today', '#/today', 'calendar-check'],
  ['Today · Hourly Schedule', '#/today/schedule', 'calendar-clock'],
  ['All Tasks', '#/tasks', 'list-todo'], ['Roadmap', '#/roadmap', 'route'],
  ['Focus Studio', '#/focus', 'timer'], ['Review Queue', '#/review', 'brain'],
  ['Analytics & Heatmap', '#/analytics', 'chart-no-axes-column'],
  ['Settings', '#/settings', 'settings'], ['Inbox', '#/inbox', 'inbox'], ['Tags', '#/tags', 'tag'],
  ['Trash', '#/trash', 'trash-2'],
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
      ...views.map(([label, href, glyph]) => ({ label, href, glyph, detail: 'View' })),
      quickCommand(),
      ...data.subjects.map(item => ({ label: item.name, href: subjectUrl(item.id), glyph: 'book-open', detail: 'Subject' })),
      ...data.tasks.map(item => ({ label: item.title, href: '#/tasks/' + item.id, glyph: 'list-todo',
        detail: 'Task · ' + names.get(item.subjectId), keywords: item.notes })),
      ...data.resources.map(item => ({ label: item.title, href: subjectUrl(item.subjectId, 'materials') + '/' + item.id,
        glyph: 'paperclip', detail: 'Material · ' + names.get(item.subjectId), keywords: [item.originalName, item.category, item.url].join(' ') })),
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
