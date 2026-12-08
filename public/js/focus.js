import { request } from './api.js';
import { openEditor, quoteForm, studySubjects, studyTasks, videoForm } from './forms.js';
import { createFocusPlayer } from './focus-player.js';
import { createStudyTimer } from './focus-timer.js';
import { methods } from './study.js';
import { action, html, icon, iconAction, option, refreshIcons } from './ui.js';
import { pageHeading } from './views.js';

function studioMarkup() {
  return '<div id="focus-studio">' + pageHeading('Focus Studio', '', {
    art: '<span class="page-icon tone-sage">' + icon('timer') + '</span>',
    controls: '<button id="focus-zen" type="button" class="button" data-action="focus-zen" aria-pressed="false">' +
      icon('maximize') + '<span>Enter Zen Mode</span></button>',
  }) +
    '<section class="focus-quote" aria-label="Motivational quote"><span class="focus-quote-icon">' + icon('quote') +
    '</span><div id="focus-quote-text"></div><div class="focus-quote-actions">' +
    action('Next quote', 'focus-next-quote', { glyph: 'arrow-right' }) +
    iconAction('Manage quotes', 'focus-manage-quotes', 'pencil') + '</div></section>' +
    '<div class="focus-grid"><section class="study-panel focus-timer" aria-labelledby="focus-timer-heading">' +
    '<div class="study-panel-heading"><h2 id="focus-timer-heading">Study timer</h2><span id="focus-phase" class="badge"></span></div>' +
    '<div class="focus-clock-face"><p id="focus-clock" role="timer" aria-label="Study timer"></p>' +
    '<p id="focus-cycle"></p><progress id="focus-progress" max="100" aria-label="Phase progress"></progress></div>' +
    '<div id="focus-timer-actions" class="focus-timer-actions"></div><div id="focus-setup" class="focus-setup"></div></section>' +
    '<section class="study-panel focus-media" aria-labelledby="focus-media-heading"><div class="study-panel-heading">' +
    '<h2 id="focus-media-heading">Study playlist</h2>' + action('Add video', 'focus-video-add', { glyph: 'plus' }) +
    '</div><div class="focus-video-stage"><div id="focus-player-host"></div><div id="focus-video-placeholder"></div></div>' +
    '<div class="focus-video-meta"><div id="focus-playing"></div><div class="focus-sound">' +
    '<button type="button" class="icon-button" id="focus-mute" data-action="focus-mute" aria-label="Mute video"></button>' +
    '<input id="focus-volume" aria-label="Video volume" type="range" min="0" max="100" step="1"></div></div>' +
    '<p id="focus-player-status" role="status" hidden></p>' +
    '<div class="focus-queue-heading"><h3>Playlist</h3><label><input id="focus-loop" type="checkbox"> Loop playlist</label></div>' +
    '<div id="focus-queue"></div></section></div></div>';
}

function studySetup(data, state) {
  const disabled = state.id ? ' disabled' : '';
  const control = (id, label, options, extra = '') => '<label class="field"><span>' + label + '</span><select id="focus-' +
    id + '"' + disabled + extra + '>' + options + '</select></label>';
  const custom = (field, label, minutes) => '<label class="field"><span>' + label + '</span><input id="focus-' + field +
    '" type="number" min="1" max="1440" step="1" required value="' + minutes + '"' + disabled + '></label>';
  return control('method', 'Study method', Object.entries(methods).map(([id, method]) => option(id, method.label, state.method)).join('')) +
    (state.method === 'custom' ? '<div class="focus-custom">' + custom('customFocus', 'Focus minutes', state.customFocus) +
      custom('customBreak', 'Break minutes', state.customBreak) + '</div>' : '') +
    control('subject', 'Subject', studySubjects(data.subjects, state.subjectId)) +
    control('task', 'Task (optional)', studyTasks(data.tasks, state.subjectId, state.taskId),
      !state.subjectId && !disabled ? ' disabled' : '') +
    (data.subjects.length ? '' : '<p class="study-muted">Create a subject to log study time.</p>');
}

export function createFocusStudio({ main, getData, mutate, notify }) {
  const quotesDialog = document.querySelector('#focus-quotes-dialog');
  const markup = new WeakMap();
  const player = createFocusPlayer(renderMedia, message => notify(message, true));
  const timer = createStudyTimer({
    paint: renderTimer,
    onLog: (record, workspaceId) => mutate(() => request('/study-sessions', { method: 'POST', body: { ...record, workspaceId } }),
      'Focus session complete. ' + record.durationMinutes + ' min logged.'),
    notify,
  });
  let root;
  let quoteId;
  let zen = false;
  let fullscreen = false;
  let title = 'Study Desk';
  let setupKey = '';

  function replace(element, content) {
    if (markup.get(element) === content) return;
    const active = document.activeElement;
    const refocus = element.contains(active) && active !== element;
    element.innerHTML = content;
    markup.set(element, content);
    if (refocus) {
      const selector = active.id ? '#' + CSS.escape(active.id) :
        '[data-action="' + CSS.escape(active.dataset.action || '') + '"][data-id="' + CSS.escape(active.dataset.id || '') + '"]';
      element.querySelector(selector)?.focus({ preventScroll: true });
    }
    refreshIcons();
  }

  function renderTimer(state, reading) {
    const tabTitle = reading.running ? reading.clock + ' • ' + (state.phase === 'focus' ? 'Focus' : 'Break') : title;
    if (document.title !== tabTitle) document.title = tabTitle;
    if (!root || !getData()) return;
    const phase = reading.countingUp ? 'Stopwatch' : { focus: 'Focus', break: 'Break', longBreak: 'Long break' }[state.phase];
    const phaseName = root.querySelector('#focus-phase');
    if (phaseName.textContent !== phase) phaseName.textContent = phase;
    const clock = root.querySelector('#focus-clock');
    if (clock.textContent !== reading.clock) clock.textContent = reading.clock;
    const cycle = root.querySelector('#focus-cycle');
    const cycleLabel = state.method === 'pomodoro' ?
      'Cycle ' + (state.phase === 'focus' ? state.cycles + 1 : state.cycles || (state.phase === 'longBreak' ? 4 : 1)) + ' of 4' :
      (reading.countingUp ? 'Elapsed time' : 'Time remaining');
    if (cycle.textContent !== cycleLabel) cycle.textContent = cycleLabel;
    const progress = root.querySelector('#focus-progress');
    progress.hidden = reading.countingUp;
    progress.value = reading.progress;
    const primary = reading.running ? ['Pause', 'pause', 'pause'] : [reading.engaged ? 'Resume' : 'Start', 'start', 'play'];
    const primaryButton = '<button id="focus-primary" type="button" class="button primary" data-action="focus-timer" data-id="' +
      primary[1] + '">' + icon(primary[2]) + '<span>' + primary[0] + '</span></button>';
    const secondary = reading.countingUp ?
      (reading.engaged ? action('Finish', 'focus-timer', { id: 'finish', glyph: 'check' }) : '') :
      action('Skip phase', 'focus-timer', { id: 'skip', glyph: 'skip-forward' });
    replace(root.querySelector('#focus-timer-actions'), primaryButton +
      action('Reset', 'focus-timer', { id: 'reset', glyph: 'refresh-cw' }) + secondary);
    const key = [state.method, state.customFocus, state.customBreak, state.subjectId, state.taskId, state.id].join('/');
    if (key !== setupKey) {
      setupKey = key;
      replace(root.querySelector('#focus-setup'), studySetup(getData(), state));
    }
  }

  function renderMedia() {
    if (!root) return;
    const settings = getData().focus;
    const selected = player.selected;
    const placeholder = root.querySelector('#focus-video-placeholder');
    placeholder.hidden = player.hasFrame;
    replace(placeholder, selected ?
      '<span class="focus-play-disc">' + icon('play') + '</span>' +
      action('Play video', 'focus-video-play', { style: 'focus-play-button' }) :
      '<span class="focus-play-disc">' + icon('video') + '</span><p>Add a YouTube video to your playlist.</p>');
    replace(root.querySelector('#focus-playing'), selected ?
      '<strong>' + html(selected.title) + '</strong><a href="' + html(selected.url) + '" target="_blank" rel="noopener noreferrer">Open on YouTube ' +
      icon('external-link') + '</a>' : '');
    const record = root.querySelector('#focus-player-status');
    record.hidden = !player.status;
    record.textContent = player.status;
    const mute = root.querySelector('#focus-mute');
    mute.setAttribute('aria-label', settings.muted ? 'Unmute video' : 'Mute video');
    mute.setAttribute('aria-pressed', String(settings.muted));
    mute.title = mute.getAttribute('aria-label');
    replace(mute, icon(settings.muted ? 'volume-x' : 'volume-2'));
    const volume = root.querySelector('#focus-volume');
    if (document.activeElement !== volume) volume.value = settings.volume;
    root.querySelector('#focus-loop').checked = settings.loop;
    const list = settings.playlist;
    replace(root.querySelector('#focus-queue'), list.length ? '<ol class="focus-video-list">' +
      list.map((item, index) => {
        const active = item.id === selected?.id;
        return '<li><button type="button" class="focus-video-choice" data-action="focus-video-play" data-id="' + html(item.id) +
          '"' + (active ? ' aria-current="true"' : '') + '>' + icon('play') + '<span>' + html(item.title) + '</span></button>' +
          '<div class="focus-item-actions">' +
          (index ? iconAction('Move up ' + item.title, 'focus-video-up', 'chevron-up', item.id) : '') +
          (index < list.length - 1 ? iconAction('Move down ' + item.title, 'focus-video-down', 'chevron-down', item.id) : '') +
          iconAction('Edit ' + item.title, 'focus-video-edit', 'pencil', item.id) +
          iconAction('Remove ' + item.title, 'focus-video-delete', 'trash-2', item.id) + '</div></li>';
      }).join('') + '</ol>' : '<p class="study-muted">Your playlist is empty.</p>');
  }

  function renderQuotes() {
    const quotes = getData().focus.quotes;
    const quote = quotes.find(item => item.id === quoteId) || quotes[0];
    quoteId = quote?.id;
    replace(root.querySelector('#focus-quote-text'), quote ? '<blockquote>' + html(quote.text) + '</blockquote>' +
      (quote.author ? '<p>' + html(quote.author) + '</p>' : '') : '<p>Add a quote to display here.</p>');
    root.querySelector('[data-action="focus-next-quote"]').disabled = quotes.length < 2;
    if (quotesDialog.open) replace(quotesDialog.querySelector('#focus-quote-list'), quotes.length ?
      '<ul class="focus-quote-list">' + quotes.map(item => '<li><div><p>' + html(item.text) + '</p>' +
        (item.author ? '<small>' + html(item.author) + '</small>' : '') + '</div><div class="focus-item-actions">' +
        iconAction('Edit quote', 'focus-quote-edit', 'pencil', item.id) +
        iconAction('Delete quote', 'focus-quote-delete', 'trash-2', item.id) + '</div></li>').join('') + '</ul>' :
      '<p class="study-muted">No personal quotes yet.</p>');
  }

  function patch(path, method, body, message = 'Playback settings saved.') {
    return mutate(() => request('/focus' + path, { method, body }), message);
  }

  function edit(collection, item) {
    const isQuote = collection === 'quotes';
    const label = isQuote ? 'quote' : 'video';
    openEditor({
      title: (item ? 'Edit ' : 'Add ') + label,
      submit: item ? 'Save changes' : 'Add ' + label,
      content: isQuote ? quoteForm(item) : videoForm(item),
      focusAfterClose: () => (isQuote ? quotesDialog : root)?.querySelector('[data-action="focus-' + label + '-add"]'),
      onSubmit: form => patch('/' + collection + (item ? '/' + item.id : ''), item ? 'PATCH' : 'POST',
        Object.fromEntries(form), item ? 'Changes saved.' : isQuote ? 'Quote added.' : 'Video added.'),
    });
  }

  function remove(collection, id) {
    const isQuote = collection === 'quotes';
    const label = isQuote ? 'quote' : 'video';
    const item = getData().focus[collection].find(record => record.id === id);
    if (!item) return;
    openEditor({
      title: 'Remove ' + label + '?', danger: true, submit: 'Remove ' + label,
      content: '<p class="dialog-note full-field">' + html(item.text || item.title) + '</p>',
      focusAfterClose: () => (isQuote ? quotesDialog : root)?.querySelector('[data-action="focus-' + label + '-add"]'),
      onSubmit: () => patch('/' + collection + '/' + id, 'DELETE', undefined, isQuote ? 'Quote removed.' : 'Video removed.'),
    });
  }

  function setZen(value) {
    zen = value;
    document.body.classList.toggle('focus-zen', zen);
    const toggle = root?.querySelector('#focus-zen');
    if (!toggle) return;
    toggle.setAttribute('aria-pressed', String(zen));
    replace(toggle, icon(zen ? 'minimize' : 'maximize') + '<span>' + (zen ? 'Exit Zen Mode' : 'Enter Zen Mode') + '</span>');
  }

  async function toggleZen() {
    setZen(!zen);
    if (!zen) {
      if (fullscreen) await document.exitFullscreen?.();
    } else {
      try {
        await document.documentElement.requestFullscreen?.();
      } catch {
        // The sidebar can still be hidden when browser fullscreen is unavailable.
      }
    }
  }

  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === document.documentElement) {
      fullscreen = true;
      if (!zen) void document.exitFullscreen?.().catch(() => {});
    } else if (fullscreen) {
      fullscreen = false;
      setZen(false);
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && zen && !fullscreen && !document.querySelector('dialog[open]')) setZen(false);
  });

  return {
    useWorkspace: timer.useWorkspace,
    get sessionActive() { return Boolean(timer.state.id); },
    quickStart(subjectId, taskId) {
      if (timer.state.id) return;
      timer.configure({ method: 'pomodoro', phase: 'focus', cycles: 0, subjectId, taskId: taskId || '' });
      timer.control('start');
    },
    selectTarget(subjectId, taskId) {
      if (timer.state.id) return false;
      timer.configure({ phase: 'focus', cycles: 0, subjectId: subjectId || '', taskId: taskId || '' });
      return true;
    },
    activate(baseTitle) {
      title = baseTitle;
      timer.activate();
    },
    render() {
      if (!root) {
        main.innerHTML = studioMarkup();
        root = main.querySelector('#focus-studio');
        player.attach(root.querySelector('#focus-player-host'));
      }
      const data = getData();
      const { state } = timer;
      if (!state.id && state.subjectId && !data.subjects.some(item => item.id === state.subjectId)) {
        timer.configure({ subjectId: '', taskId: '' });
      }
      if (!state.id && state.taskId && !data.tasks.some(item => item.id === state.taskId && item.subjectId === state.subjectId)) {
        timer.configure({ taskId: '' });
      }
      setupKey = '';
      player.sync(data.focus);
      renderMedia();
      renderQuotes();
      timer.tick();
    },
    leave() {
      if (!root) return;
      if (quotesDialog.open) quotesDialog.close();
      player.detach();
      setZen(false);
      if (fullscreen) void document.exitFullscreen?.().catch(() => {});
      root = undefined;
    },
    change(target) {
      switch (target.id) {
        case 'focus-method': return timer.configure({ method: target.value });
        case 'focus-subject': return timer.configure({ subjectId: target.value, taskId: '' });
        case 'focus-task': return timer.configure({ taskId: target.value });
        case 'focus-customFocus':
        case 'focus-customBreak':
          if (target.reportValidity()) return timer.configure({ [target.id.slice(6)]: target.valueAsNumber });
          return;
        case 'focus-loop': return patch('', 'PATCH', { loop: target.checked });
        case 'focus-volume': return patch('', 'PATCH', { volume: Number(target.value) });
      }
    },
    input(target) {
      if (target.id === 'focus-volume') player.applyAudio({ ...getData().focus, volume: Number(target.value) });
    },
    actions: {
      'focus-zen': toggleZen,
      'focus-timer': command => {
        if (command === 'start' && [...root.querySelectorAll('.focus-custom input')].some(input => !input.reportValidity())) return;
        timer.control(command);
      },
      'focus-video-play': id => player.play(id),
      'focus-video-add': () => edit('playlist'),
      'focus-video-edit': id => edit('playlist', getData().focus.playlist.find(item => item.id === id)),
      'focus-video-delete': id => remove('playlist', id),
      'focus-video-up': id => patch('/playlist/' + id + '/move', 'PATCH', { offset: -1 }),
      'focus-video-down': id => patch('/playlist/' + id + '/move', 'PATCH', { offset: 1 }),
      'focus-mute': () => patch('', 'PATCH', { muted: !getData().focus.muted }),
      'focus-next-quote': () => {
        const quotes = getData().focus.quotes;
        quoteId = quotes[(quotes.findIndex(item => item.id === quoteId) + 1) % quotes.length]?.id;
        renderQuotes();
      },
      'focus-manage-quotes': () => { quotesDialog.showModal(); renderQuotes(); },
      'focus-quotes-close': () => quotesDialog.close(),
      'focus-quote-add': () => edit('quotes'),
      'focus-quote-edit': id => edit('quotes', getData().focus.quotes.find(item => item.id === id)),
      'focus-quote-delete': id => remove('quotes', id),
    },
  };
}
