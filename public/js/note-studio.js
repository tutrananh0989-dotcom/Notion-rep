import { request } from './api.js';
import { t } from './i18n.js';
import { analyzeNote, knowledgeIndex } from './note-model.js';
import { setupNoteMenu } from './note-menu.js';
import { showGraph } from './note-graph.js';
import { renderNote } from './note-render.js';
import { html, notify } from './ui.js';

async function cardId(key) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function createNoteStudio({ getData, mutate, flushSplit }) {
  const dialog = document.querySelector('#knowledge-dialog');
  const closeMenu = setupNoteMenu(getData);
  let mode = 'write', editorKey, session, dialogWorkspace, countTimer;
  const form = () => document.querySelector('#notes-form');

  function updateCount(panel) {
    const count = analyzeNote(panel.elements.notes.value).cards.length;
    const button = panel.querySelector('[data-recall]');
    button.textContent = t('notes.quickRecall') + ' (' + count + ')';
    button.disabled = !count;
  }
  function display(panel) {
    panel.dataset.mode = mode;
    for (const button of panel.querySelectorAll('[data-note-mode]')) {
      button.setAttribute('aria-pressed', String(button.dataset.noteMode === mode));
    }
    const preview = panel.querySelector('.note-preview');
    preview.hidden = mode !== 'preview';
    panel.elements.notes.hidden = mode !== 'write';
    if (mode === 'preview') renderNote(preview, panel.elements.notes.value, knowledgeIndex(getData()));
  }
  function sync() {
    closeMenu();
    const data = getData();
    if (dialog.open && dialogWorkspace !== data.workspaceId) dialog.close();
    const panel = form();
    const key = panel && data.workspaceId + '/' + panel.dataset.id;
    if (key !== editorKey) mode = 'write';
    editorKey = key;
    if (!panel) return;
    display(panel);
    updateCount(panel);
  }

  async function saveDraft(id, source, workspaceId) {
    await flushSplit(id);
    if (getData().workspaceId !== workspaceId) throw new Error('The workspace has been replaced.');
    if (getData().subjects.find(s => s.id === id)?.notes !== source) {
      await mutate(() => request('/subjects/' + id, { method: 'PATCH', body: { notes: source, workspaceId } }));
    }
  }
  async function startRecall(panel) {
    const id = panel.dataset.id, { workspaceId } = getData();
    const source = panel.elements.notes.value;
    const cards = analyzeNote(source).cards;
    if (!cards.length) return;
    await saveDraft(id, source, workspaceId);
    const queue = await Promise.all(cards.map(async card => ({ ...card, id: await cardId(card.key) })));
    if (form()?.dataset.id !== id || getData().workspaceId !== workspaceId || dialog.open) return;
    session = { id, workspaceId, queue, total: queue.length, attempts: 0, missed: 0, flipped: false, busy: false };
    dialogWorkspace = workspaceId;
    paintRecall();
    dialog.showModal();
  }
  function paintRecall() {
    const s = session, card = s.queue[0];
    dialog.innerHTML = '<header class="dialog-header"><h2 id="knowledge-title">' + html(t('notes.recallTitle')) + '</h2>' +
      '<button class="button" data-studio-close>' + html(t('common.close')) + '</button></header>' +
      (card ? '<div class="recall-body"><div class="recall-progress">' + html(t('notes.recallCardOf', { current: s.total - s.queue.length + 1, total: s.total })) +
        '<progress max="' + s.total + '" value="' + (s.total - s.queue.length) + '"></progress></div>' +
        '<article class="recall-card" tabindex="0" aria-label="' + html(t('notes.recallShowAnswer')) + '"><small>' + html(s.flipped ? 'A' : 'Q') +
        '</small><div class="studio-markdown"></div></article><div class="recall-actions">' +
        (s.flipped ? '<button class="button" data-grade="again"><kbd>1</kbd> ' + html(t('notes.recallAgain')) + '</button>' +
          '<button class="button primary" data-grade="good"><kbd>2</kbd> ' + html(t('notes.recallGood')) + '</button>' :
          '<button class="button primary" data-flip>' + html(t('notes.recallShowAnswer')) + ' <kbd>Space</kbd></button>') + '</div></div>' :
        '<div class="recall-complete"><h3>' + html(t('notes.recallDone')) + '</h3><p>' + s.total +
        ' · ' + html(t('review.reviewsCount', { count: s.attempts })) + '</p><button class="button primary" data-studio-close>' + html(t('common.done')) + '</button></div>');
    if (card) renderNote(dialog.querySelector('.studio-markdown'), s.flipped ? card.back : card.front, knowledgeIndex(getData()));
    if (dialog.open) (dialog.querySelector('.recall-card') || dialog.querySelector('.primary')).focus();
  }
  function flip() {
    if (!session?.queue.length || session.busy) return;
    session.flipped = !session.flipped;
    paintRecall();
  }
  async function grade(result) {
    const s = session;
    if (!s?.flipped || s.busy || !s.queue.length) return;
    s.busy = true;
    for (const button of dialog.querySelectorAll('[data-grade]')) button.disabled = true;
    const card = s.queue[0];
    const previous = getData().subjects.find(subject => subject.id === s.id)?.flashcardStats?.[card.id];
    const reviewedAt = s.reviewTime ??= new Date(Math.max(Date.now(), (Date.parse(previous?.reviewedAt) || 0) + 1)).toISOString();
    try {
      await mutate(() => request('/subjects/' + s.id + '/flashcards/' + card.id + '/review', {
        method: 'PUT', body: { workspaceId: s.workspaceId, result, reviewedAt },
      }));
      if (session !== s) return;
      s.queue.shift();
      if (result === 'again') { s.queue.push(card); s.missed++; }
      s.attempts++;
      s.flipped = false;
      s.reviewTime = null;
    } catch (error) {
      notify(error.message, true);
    } finally {
      s.busy = false;
      if (session === s) paintRecall();
    }
  }
  document.addEventListener('input', e => {
    if (e.target.id !== 'subject-notes') return;
    const panel = e.target.form;
    clearTimeout(countTimer);
    countTimer = setTimeout(() => { if (panel.isConnected) updateCount(panel); }, 100);
  });
  document.addEventListener('click', async e => {
    const link = e.target.closest('.note-preview a.wiki-pill');
    if (link && form()?.dataset.dirty && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      try {
        await saveDraft(form().dataset.id, form().elements.notes.value, getData().workspaceId);
        location.hash = link.hash;
      } catch (error) { notify(error.message, true); }
      return;
    }
    const button = e.target.closest('[data-note-mode], [data-recall], [data-graph]');
    if (!button) return;
    try {
      if (button.hasAttribute('data-note-mode')) {
        mode = button.dataset.noteMode;
        display(button.form);
        if (mode === 'write') button.form.elements.notes.focus();
      } else if (button.hasAttribute('data-recall')) {
        button.disabled = true;
        try { await startRecall(button.form); }
        finally { if (button.isConnected) updateCount(button.form); }
      } else if (!dialog.open) {
        const { workspaceId } = getData(), route = location.hash;
        const panel = form();
        if (panel?.dataset.dirty) await saveDraft(panel.dataset.id, panel.elements.notes.value, workspaceId);
        else await flushSplit(button.dataset.graph);
        if (getData().workspaceId !== workspaceId || location.hash !== route || dialog.open) return;
        dialogWorkspace = workspaceId;
        showGraph(dialog, getData(), button.dataset.graph);
      }
    } catch (error) { notify(error.message, true); }
  });
  dialog.addEventListener('click', e => {
    if (e.target === dialog || e.target.closest('[data-studio-close]')) return dialog.close();
    const button = e.target.closest('[data-grade]');
    if (button) return void grade(button.dataset.grade);
    if (e.target.closest('[data-flip], .recall-card') && !e.target.closest('a, summary')) flip();
  });
  dialog.addEventListener('keydown', e => {
    if (!session || e.ctrlKey || e.metaKey || e.altKey || ![' ', '1', '2'].includes(e.key)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.key === ' ') flip();
    else void grade(e.key === '1' ? 'again' : 'good');
  });
  dialog.addEventListener('close', () => { session = null; dialog.replaceChildren(); });
  window.addEventListener('hashchange', () => { if (dialog.open) dialog.close(); });
  return { sync };
}
