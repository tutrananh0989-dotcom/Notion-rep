import purifier from '/vendor/purify.js';
import highlight from '/vendor/highlight.js';
import { noteParser } from './note-model.js';

const tags = ('p br hr h1 h2 h3 h4 h5 h6 blockquote ul ol li input table thead tbody tr th td pre code ' +
  'a img strong b em i del s div span sub sup kbd details summary studio-math studio-wiki').split(' ');
let localKatex;

export function renderNote(container, source, index) {
  const fragment = purifier.sanitize(noteParser.parse(source), {
    RETURN_DOM_FRAGMENT: true, ALLOWED_TAGS: tags,
    ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'open', 'type', 'checked', 'start', 'align', 'display', 'class'],
    ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  });
  // Class names participate in app-wide event delegation. Only language hints come from notes.
  for (const element of fragment.querySelectorAll('[class]')) {
    if (!element.matches('pre > code') || !/^language-[\w+-]+$/i.test(element.className)) element.removeAttribute('class');
  }
  for (const code of fragment.querySelectorAll('pre > code')) {
    const language = code.className.slice('language-'.length);
    if (language && highlight.getLanguage(language)) {
      code.innerHTML = highlight.highlight(code.textContent, { language, ignoreIllegals: true }).value;
    } else if (!language && code.textContent.length <= 12000) {
      code.innerHTML = highlight.highlightAuto(code.textContent, ['javascript', 'python', 'bash', 'sql', 'json', 'css', 'xml']).value;
    }
  }
  for (const input of fragment.querySelectorAll('input')) {
    if (input.type !== 'checkbox') input.remove();
    else input.disabled = true;
  }
  for (const img of fragment.querySelectorAll('img')) {
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
  }
  for (const token of fragment.querySelectorAll('studio-wiki')) {
    const ref = token.textContent;
    const target = index.resolve(ref);
    const pill = document.createElement(target ? 'a' : 'span');
    pill.className = target ? 'wiki-pill' : 'wiki-missing';
    pill.textContent = target?.title ?? '[[' + ref + ']]';
    if (target) pill.href = target.href;
    pill.title = target ? target.type + ' · ' + target.title : 'Unresolved workspace link';
    token.replaceWith(pill);
  }
  for (const quote of fragment.querySelectorAll('blockquote')) {
    const first = quote.querySelector(':scope > p:first-child')?.firstChild;
    const mark = first?.nodeType === Node.TEXT_NODE && /^\[!(TIP|WARNING|NOTE)\](?:\s|$)/i.exec(first.data);
    if (!mark) continue;
    first.data = first.data.slice(mark[0].length);
    quote.className = 'note-callout callout-' + mark[1].toLowerCase();
    const label = document.createElement('strong');
    label.textContent = mark[1][0].toUpperCase() + mark[1].slice(1).toLowerCase();
    quote.prepend(label);
  }
  const formulae = [...fragment.querySelectorAll('studio-math')];
  container.replaceChildren(fragment);
  if (formulae.length) {
    const library = globalThis.katex || (localKatex ??= import('/vendor/katex/katex.mjs').then(m => m.default));
    Promise.resolve(library).then(katex => {
      for (const el of formulae) katex.render(el.textContent, el, {
        displayMode: el.hasAttribute('display'), trust: false, throwOnError: false, maxSize: 15, maxExpand: 500,
      });
    }).catch(() => { localKatex = undefined; }); // Keep the readable formula if the library is unavailable.
  }
}
