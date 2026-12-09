import { html } from './ui.js';
import { t } from './i18n.js';
import { knowledgeIndex } from './note-model.js';

const commandDefs = [
  ['notes.menuHeading1', '# Heading', 'Heading'],
  ['notes.menuHeading2', '## Heading', 'Heading'],
  ['notes.menuCallout', '> [!TIP]\n> Your tip', 'Your tip'],
  ['notes.menuRecall', '<details>\n<summary>Question</summary>\n\nAnswer\n\n</details>', 'Question'],
  ['notes.menuChecklist', '- [ ] Task', 'Task'],
  ['notes.menuTable', '| Column | Value |\n| --- | --- |\n| Item | Detail |', 'Column'],
  ['notes.menuCode', '```js\n// Code\n```', '// Code'],
  ['notes.menuMath', '$$\nx^2 + y^2 = z^2\n$$', 'x^2 + y^2 = z^2'],
];
const isEditor = el => el?.matches?.('#subject-notes, #split-notes, [data-subject-editor]');

function caretPosition(editor) {
  const mirror = document.createElement('div');
  const style = getComputedStyle(editor);
  for (const prop of ['font', 'lineHeight', 'letterSpacing', 'padding', 'border', 'boxSizing', 'tabSize', 'textAlign']) {
    mirror.style[prop] = style[prop];
  }
  Object.assign(mirror.style, { position: 'fixed', visibility: 'hidden', whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word', width: editor.clientWidth + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth) + 'px' });
  mirror.textContent = editor.value.slice(0, editor.selectionStart);
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  mirror.append(marker);
  document.body.append(mirror);
  const rect = editor.getBoundingClientRect();
  const x = rect.left + marker.offsetLeft - editor.scrollLeft;
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
  const y = rect.top + marker.offsetTop - editor.scrollTop + lineHeight;
  mirror.remove();
  return { x, y: Math.min(rect.bottom, Math.max(rect.top, y)) };
}

export function setupNoteMenu(getData) {
  const menu = document.createElement('div');
  menu.id = 'note-completions';
  menu.setAttribute('role', 'listbox');
  menu.hidden = true;
  document.body.append(menu);
  let editor, options = [], selected = 0, from, end;
  function close() {
    editor?.removeAttribute('aria-activedescendant');
    editor?.removeAttribute('aria-controls');
    editor = null;
    menu.hidden = true;
  }
  function highlight(index) {
    selected = index;
    for (const [i, row] of [...menu.children].entries()) row.setAttribute('aria-selected', String(i === index));
    const row = menu.children[index];
    editor.setAttribute('aria-activedescendant', row.id);
    row.scrollIntoView({ block: 'nearest' });
  }
  function update(input) {
    if (!isEditor(input) || input.selectionStart !== input.selectionEnd) return close();
    const pos = input.selectionStart;
    const line = input.value.slice(0, pos).split('\n').pop();
    const wiki = /\[\[([^\[\]]*)$/.exec(line);
    const slash = !wiki && /(?:^|\s)\/([^/\s]*(?: [^/\s]+)*)$/.exec(line);
    if (!wiki && !slash) return close();
    const query = (wiki || slash)[1].toLowerCase();
    from = pos - (wiki || slash)[1].length - (wiki ? 2 : 1);
    end = pos + (wiki && input.value.slice(pos, pos + 2) === ']]' ? 2 : 0);
    if (wiki) {
      const index = knowledgeIndex(getData());
      const names = new Map(getData().subjects.map(s => [s.id, s.name]));
      options = index.targets.filter(t => t.title.toLowerCase().includes(query)).map(t => ({
        title: t.title, detail: t.type + (t.type === 'subject' ? '' : ' · ' + names.get(t.subjectId)),
        value: '[[' + index.reference(t) + ']]',
      }));
    } else {
      options = commandDefs
        .map(([key, value, placeholder]) => ({ title: t(key), value, placeholder }))
        .filter(({ title }) => title.toLowerCase().includes(query));
    }
    if (!options.length) return close();
    editor = input;
    const parent = input.closest('dialog') || document.body;
    if (menu.parentNode !== parent) parent.append(menu);
    input.setAttribute('aria-controls', menu.id);
    menu.setAttribute('aria-label', wiki ? 'Workspace links' : 'Markdown commands');
    menu.innerHTML = options.map((o, i) => '<div role="option" data-option="' + i + '" id="note-option-' + i +
      '"><span>' + html(o.title) + '</span>' + (o.detail ? '<small>' + html(o.detail) + '</small>' : '') + '</div>').join('');
    menu.hidden = false;
    const { x, y } = caretPosition(input);
    menu.style.left = Math.max(6, Math.min(innerWidth - menu.offsetWidth - 6, x)) + 'px';
    menu.style.top = Math.max(6, y + menu.offsetHeight > innerHeight - 6 ? y - menu.offsetHeight - 24 : y + 3) + 'px';
    highlight(0);
  }
  function insert(i) {
    const input = editor, option = options[i];
    if (!input || !option) return;
    const prefix = option.placeholder && /\S/.test(input.value.slice(0, from).split('\n').pop()) ? '\n' : '';
    const value = prefix + option.value;
    if (input.value.length - (end - from) + value.length > input.maxLength) return close();
    input.setRangeText(value, from, end, 'end');
    if (option.placeholder) {
      const start = from + value.indexOf(option.placeholder);
      input.setSelectionRange(start, start + option.placeholder.length);
    }
    close();
    input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  document.addEventListener('input', event => { if (isEditor(event.target) && !event.isComposing) update(event.target); });
  document.addEventListener('keydown', event => {
    if (!editor || event.target !== editor || event.isComposing) return;
    if (event.key === 'Escape') close();
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      highlight((selected + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (event.key === 'Enter') insert(selected);
    else { if (['Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) close(); return; }
    event.preventDefault();
    event.stopPropagation();
  }, true);
  menu.addEventListener('pointerdown', e => e.preventDefault());
  menu.addEventListener('click', e => { const row = e.target.closest('[data-option]'); if (row) insert(Number(row.dataset.option)); });
  document.addEventListener('pointerdown', e => { if (!menu.contains(e.target)) close(); });
  document.addEventListener('focusout', e => { if (e.target === editor) close(); });
  document.addEventListener('scroll', e => { if (!menu.contains(e.target)) close(); }, true);
  window.addEventListener('resize', close);
  return close;
}
