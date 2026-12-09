import { Marked } from 'marked';
import { html, subjectUrl } from './ui.js';
import { materialUrl } from './knowledge-ui.js';

// Read the same Markdown token tree for rendering, flashcards, and graph edges.
// In particular, examples in code spans and fenced blocks stay literal.
const wiki = {
  name: 'wiki', level: 'inline',
  start: src => src.indexOf('[['),
  tokenizer(src) {
    const match = /^\[\[([^\]\n]+)\]\]/.exec(src);
    if (match && !this.lexer.state.inLink) return { type: 'wiki', raw: match[0], text: match[1].trim() };
  },
  renderer: token => '<studio-wiki>' + html(token.text) + '</studio-wiki>',
};

const math = {
  name: 'math', level: 'inline',
  start: src => src.indexOf('$'),
  tokenizer(src) {
    const match = /^\$\$((?:\\[\s\S]|(?!\$\$)[^\\])+?)\$\$/.exec(src) ||
      /^\$(?![\s$])((?:\\[^\n]|[^\\$\n])+?)\$(?!\d)/.exec(src);
    if (match) return { type: 'math', raw: match[0], text: match[1], display: src.startsWith('$$') };
  },
  renderer: token => '<studio-math' + (token.display ? ' display' : '') + '>' + html(token.text) + '</studio-math>',
};

const blockMath = {
  name: 'blockMath', level: 'block',
  start: src => src.search(/^ {0,3}\$\$[ \t]*$/m),
  tokenizer(src) {
    const match = /^ {0,3}\$\$[ \t]*\n([\s\S]*?)\n {0,3}\$\$[ \t]*(?:\n|$)/.exec(src);
    if (match) return { type: 'blockMath', raw: match[0], text: match[1], display: true };
  },
  renderer: math.renderer,
};

function cardToken(lexer, type, raw, front, back, open = false) {
  return { type, raw, front: front.trim(), back: back.trim(), open,
    question: lexer.inlineTokens(front.trim()), answer: lexer.blockTokens(back.trim(), []) };
}

const details = {
  name: 'noteDetails', level: 'block', childTokens: ['question', 'answer'],
  start: src => src.search(/^[ ]{0,3}<details\b/im),
  tokenizer(src) {
    const head = /^ {0,3}<details(\s+open)?\s*>\s*<summary\s*>([\s\S]*?)<\/summary>/i.exec(src);
    if (!head) return;
    let depth = 1;
    const tags = /<\/?details\b[^>]*>/gi;
    tags.lastIndex = head[0].length;
    for (let tag; (tag = tags.exec(src));) {
      depth += tag[0][1] === '/' ? -1 : 1;
      if (!depth) return cardToken(this.lexer, 'noteDetails', src.slice(0, tags.lastIndex),
        head[2], src.slice(head[0].length, tag.index), Boolean(head[1]));
    }
  },
  renderer(token) {
    return '<details' + (token.open ? ' open' : '') + '><summary>' + this.parser.parseInline(token.question) +
      '</summary>' + this.parser.parse(token.answer) + '</details>\n';
  },
};

const qa = {
  name: 'noteQA', level: 'block', childTokens: ['question', 'answer'],
  start: src => src.search(/^Q:[ \t]+/im),
  tokenizer(src) {
    const match = /^Q:[ \t]+([^\n]+?)(?:[ \t]+\/[ \t]+|\n[ \t]*)A:[ \t]*([^\n]*(?:\n(?![ \t]*\n|Q:[ \t]|<\/?details\b)[^\n]+)*)/i.exec(src);
    if (match) return cardToken(this.lexer, 'noteQA', match[0], match[1], match[2]);
  },
  renderer(token) {
    return '<p><strong>Q:</strong> ' + this.parser.parseInline(token.question) + '</p>' +
      '<div><strong>A:</strong> ' + this.parser.parse(token.answer) + '</div>';
  },
};

export const noteParser = new Marked({ gfm: true, extensions: [wiki, math, blockMath, details, qa] });

export function analyzeNote(source) {
  const links = new Set(), cards = new Map();
  noteParser.walkTokens(noteParser.lexer(source), token => {
    if (token.type === 'wiki') links.add(token.text);
    if (['noteDetails', 'noteQA'].includes(token.type) && token.front && token.back) {
      const key = JSON.stringify([token.front, token.back]);
      cards.set(key, { key, front: token.front, back: token.back });
    }
  });
  return { links: [...links], cards: [...cards.values()] };
}

let indexedWorkspace, cachedIndex;
export function knowledgeIndex(data) {
  if (data === indexedWorkspace) return cachedIndex;
  const targets = [], byTitle = new Map(), byId = new Map();
  function add(type, item, title, subjectId, href) {
    const target = { type, id: item.id, title, subjectId, href };
    targets.push(target);
    const key = title.trim().toLowerCase();
    if (!byTitle.has(key)) byTitle.set(key, []);
    byTitle.get(key).push(target);
    byId.set(type + ':' + item.id, target);
  }
  for (const s of data.subjects) add('subject', s, s.name, s.id, subjectUrl(s.id, 'notes'));
  for (const t of data.tasks) add('task', t, t.title, t.subjectId, '#/tasks/' + t.id);
  for (const r of data.resources) add('material', r, r.title, r.subjectId, materialUrl(r));
  function resolve(ref) {
    if (byId.has(ref)) return byId.get(ref);
    const options = byTitle.get(ref.trim().toLowerCase());
    return options?.length === 1 ? options[0] : undefined;
  }
  function reference(target) {
    return resolve(target.title) === target && !/[\[\]\r\n]/.test(target.title)
      ? target.title : target.type + ':' + target.id;
  }
  const backlinks = new Map(), edges = new Map();
  function edge(a, b) {
    const ids = [a, b].sort(), key = JSON.stringify(ids);
    if (!edges.has(key)) edges.set(key, { a: ids[0], b: ids[1], linked: false, tags: [] });
    return edges.get(key);
  }
  for (const type of ['subject', 'task']) {
    for (const item of type === 'subject' ? data.subjects : data.tasks) {
      if (!item.notes?.includes('[[')) continue;
      const source = byId.get(type + ':' + item.id);
      for (const ref of analyzeNote(item.notes).links) {
        const destination = resolve(ref)?.subjectId;
        if (!destination || (type === 'subject' && destination === source.subjectId)) continue;
        if (!backlinks.has(destination)) backlinks.set(destination, new Set());
        backlinks.get(destination).add(source);
        if (destination !== source.subjectId) edge(source.subjectId, destination).linked = true;
      }
    }
  }
  const tagged = new Map();
  for (const item of [...data.tasks, ...data.resources]) {
    for (const tag of item.tags ?? []) {
      if (!tagged.has(tag)) tagged.set(tag, new Set());
      tagged.get(tag).add(item.subjectId);
    }
  }
  for (const [tag, subjects] of tagged) {
    const ids = [...subjects];
    ids.forEach((a, i) => ids.slice(i + 1).forEach(b => edge(a, b).tags.push(tag)));
  }
  indexedWorkspace = data;
  return cachedIndex = { targets, resolve, reference, backlinks, edges: [...edges.values()] };
}
