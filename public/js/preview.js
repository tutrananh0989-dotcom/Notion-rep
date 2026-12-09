import { request } from './api.js';
import { t } from './i18n.js';
import { fileKind } from './knowledge.js';
import { materialUrl } from './knowledge-ui.js';
import { html, icon, notify, sizeLabel } from './ui.js';

function markdown(text) {
  const blocks = text.replace(/\r\n?/g, '\n').split(/(^```[^\n]*\n[\s\S]*?^\s*```[ \t]*(?:\n|$))/m);
  // Build the preview from escaped text only. Uploaded HTML stays visible as text.
  return blocks.map(block => {
    if (block.startsWith('```') && /\n\s*```[ \t]*\n?$/.test(block)) {
      return '<pre><code>' + html(block.slice(block.indexOf('\n') + 1).replace(/\n\s*```[ \t]*\n?$/, '')) + '</code></pre>';
    }
    return block.trim().split(/\n\s*\n/).filter(Boolean).map(paragraph => {
      const lines = paragraph.split('\n');
      const bullet = /^\s*[-*+]\s+/;
      const numbered = /^\s*\d+\.\s+/;
      const list = lines.every(line => bullet.test(line)) ? ['ul', bullet] :
        lines.every(line => numbered.test(line)) ? ['ol', numbered] : null;
      if (list) return '<' + list[0] + '>' + lines.map(line => '<li>' + html(line.replace(list[1], '')) + '</li>').join('') + '</' + list[0] + '>';
      const title = lines[0].match(/^(#{1,6})\s+(.+)$/);
      const level = title && Math.min(6, title[1].length + 2);
      const heading = title ? '<h' + level + '>' + html(title[2]) + '</h' + level + '>' : '';
      const body = (title ? lines.slice(1) : lines).map(html).join('<br>');
      return heading + (body ? '<p>' + body + '</p>' : '');
    }).join('');
  }).join('');
}

export function createPreview({ main, getData, mutate }) {
  let root;
  let selectedKey;
  let previewRequest;
  let wide = false;
  let zoom = 100;
  const drafts = new Map();

  function key(subjectId) {
    return getData().workspaceId + '/' + subjectId;
  }

  function updateNotes(subjectId, draft) {
    if (root?.dataset.subjectKey !== key(subjectId)) return;
    const status = root.querySelector('#preview-notes-status');
    status.textContent = draft?.error ? t('app.tryAgain') : draft ? t('notes.saving') : t('notes.saved');
    status.toggleAttribute('data-error', Boolean(draft?.error));
    root.querySelector('#retry-preview-notes').hidden = !draft?.error;
  }

  async function flush(subjectId) {
    const subjectKey = key(subjectId);
    const draft = drafts.get(subjectKey);
    if (!draft) return;
    clearTimeout(draft.timer);
    if (draft.saving) {
      await draft.saving;
      return flush(subjectId);
    }
    const notes = draft.value;
    const workspaceId = getData().workspaceId;
    draft.error = false;
    updateNotes(subjectId, draft);
    draft.saving = mutate(() => request('/subjects/' + subjectId, { method: 'PATCH', body: { notes, workspaceId } }), undefined, () => {
      if (draft.value === notes) drafts.delete(subjectKey);
    });
    try {
      await draft.saving;
    } catch (error) {
      draft.error = true;
      throw error;
    } finally {
      draft.saving = null;
      updateNotes(subjectId, drafts.get(subjectKey));
    }
  }

  function saveDraft(subjectId) {
    void flush(subjectId).catch(error => notify(error.message, true));
  }

  function editNotes(subjectId, value) {
    const subjectKey = key(subjectId);
    const draft = drafts.get(subjectKey) || {};
    draft.value = value;
    draft.error = false;
    clearTimeout(draft.timer);
    drafts.set(subjectKey, draft);
    draft.timer = setTimeout(() => saveDraft(subjectId), 500);
    updateNotes(subjectId, draft);
  }

  async function showFile(item, kind, content, signal) {
    const url = item.fileUrl + '?preview=1';
    const fallback = '<div class="preview-file-card">' + icon('file-text') + '<strong>' + html(item.originalName) +
      '</strong><span>' + html(sizeLabel(item.size)) + '</span><a class="button" href="' + html(item.fileUrl) +
      '?download=1">' + icon('download') + ' ' + html(t('subject.downloadFile')) + '</a></div>';
    if (!kind) {
      content.innerHTML = fallback;
      return;
    }
    try {
      const text = kind === 'text' || kind === 'markdown';
      const response = await fetch(url, { method: text ? 'GET' : 'HEAD', signal });
      if (!response.ok) throw new Error(response.status === 413 ? 'This file is too large to preview.' : 'Preview unavailable.');
      if (text) {
        const source = await response.text();
        content.innerHTML = kind === 'markdown' ? '<article class="preview-markdown">' + markdown(source) + '</article>' :
          '<pre class="preview-text">' + html(source) + '</pre>';
      } else {
        const element = document.createElement(kind === 'pdf' ? 'iframe' : 'img');
        if (kind === 'pdf') element.title = item.title;
        else {
          element.alt = item.title;
          element.addEventListener('error', () => { content.innerHTML = fallback; }, { once: true });
        }
        element.src = url;
        content.replaceChildren(element);
      }
    } catch (error) {
      if (signal.aborted) return;
      content.innerHTML = '<p class="preview-message" role="status">' + html(error.message) + '</p>' + fallback;
    }
  }

  return {
    flush,
    sync(subject, item) {
      const itemKey = item && key(subject.id) + '/' + item.id;
      if (!item || selectedKey !== itemKey) {
        previewRequest?.abort();
        root?.remove();
        root = null;
        selectedKey = null;
      }
      if (!item) return;
      if (root?.isConnected) {
        const editor = root.querySelector('#split-notes');
        if (!drafts.has(key(subject.id)) && editor.value !== subject.notes) editor.value = subject.notes;
        return;
      }
      selectedKey = itemKey;
      zoom = 100;
      const kind = fileKind(item.originalName);
      root = document.createElement('section');
      root.id = 'subject-split';
      root.className = 'subject-split';
      root.dataset.subjectKey = key(subject.id);
      root.dataset.wide = String(wide);
      root.innerHTML = '<header class="split-toolbar"><div><h2>' + html(item.title) + '</h2><small>' +
        html(item.originalName + ' · ' + sizeLabel(item.size)) + '</small></div><div class="split-actions">' +
        '<button type="button" class="button" id="split-width" aria-label="Toggle split pane widths"></button>' +
        '<a class="button" href="' + html(item.fileUrl) + '?download=1">' + icon('download') + ' ' + html(t('common.download')) + '</a>' +
        '<a class="button" id="split-close" href="' + materialUrl(item) + '">' + html(t('notes.splitClose')) + '</a></div></header>' +
        '<div class="split-panes"><section class="split-viewer" aria-label="' + html(t('common.preview')) + '">' +
        (kind === 'image' ? '<div class="image-zoom" aria-label="Zoom"><button class="button" data-zoom="-25" aria-label="-">−</button>' +
          '<button class="button" data-zoom="0" aria-label="100%">100%</button><button class="button" data-zoom="25" aria-label="+">+</button></div>' : '') +
        '<div class="preview-content"><p class="preview-message">' + html(t('app.loading')) + '</p></div></section>' +
        '<section class="split-notes"><header><label for="split-notes">' + html(t('subject.subjectNotes')) + '</label>' +
        '<span id="preview-notes-status" role="status"></span><button id="retry-preview-notes" class="button" hidden>' + html(t('app.tryAgain')) + '</button></header>' +
        '<textarea id="split-notes" maxlength="100000" placeholder="' + html(t('subject.writeMarkdown')) + '"></textarea></section></div>';
      main.append(root);
      const editor = root.querySelector('#split-notes');
      const draft = drafts.get(key(subject.id));
      editor.value = draft?.value ?? subject.notes;
      updateNotes(subject.id, draft);
      editor.addEventListener('input', () => editNotes(subject.id, editor.value));
      editor.addEventListener('change', () => saveDraft(subject.id));
      root.querySelector('#retry-preview-notes').addEventListener('click', () => saveDraft(subject.id));
      const width = root.querySelector('#split-width');
      width.textContent = wide ? '65 / 35' : '50 / 50';
      width.addEventListener('click', () => {
        wide = !wide;
        width.textContent = wide ? '65 / 35' : '50 / 50';
        root.dataset.wide = String(wide);
      });
      const content = root.querySelector('.preview-content');
      const tools = root.querySelector('.image-zoom');
      tools?.addEventListener('click', event => {
        const button = event.target.closest('[data-zoom]');
        if (!button) return;
        const delta = Number(button.dataset.zoom);
        zoom = delta ? Math.min(300, Math.max(50, zoom + delta)) : 100;
        content.style.setProperty('--preview-zoom', zoom + '%');
        tools.querySelector('[data-zoom="0"]').textContent = zoom + '%';
      });
      previewRequest = new AbortController();
      void showFile(item, kind, content, previewRequest.signal);
    },
  };
}
