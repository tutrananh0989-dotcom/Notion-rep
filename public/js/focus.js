import { request } from './api.js';
import { ambientChannels, createAmbientMixer } from './focus-ambient.js';
import { openEditor, quoteForm, studySubjects, studyTasks, videoForm } from './forms.js';
import { createFocusPlayer } from './focus-player.js';
import { createStudyTimer } from './focus-timer.js';
import { getLanguage, getLocale, methodLabel, t } from './i18n.js';
import { breakPrompts, durationLabel, methods } from './study.js';
import { action, colors, html, icon, iconAction, option, refreshIcons } from './ui.js';
import { pageHeading } from './views.js';

const ambientChannelKey = { brownNoise: 'focus.brownNoise', rain: 'focus.rain', whiteNoise: 'focus.whiteNoise' };
const fmtTime = ms => new Intl.DateTimeFormat(getLocale(), { hour: 'numeric', minute: '2-digit' }).format(ms);

function ratingLabels() {
  return getLanguage() === 'vi'
    ? ['Xao nhãng', 'Phân tán', 'Ổn định', 'Tập trung', 'Tập trung sâu']
    : ['Distracted', 'Scattered', 'Steady', 'Focused', 'Deep focus'];
}

function ambientPopoverMarkup() {
  const sliders = ambientChannels.map(channel => {
    const label = t(ambientChannelKey[channel.key] || channel.label);
    return '<div class="focus-ambient-row">' +
      '<div class="focus-ambient-label">' +
        '<span class="focus-ambient-icon">' + icon(channel.icon) + '</span>' +
        '<div><strong data-ambient-label="' + channel.key + '">' + html(label) + '</strong></div>' +
        '<span id="focus-ambient-val-' + channel.key + '" class="focus-ambient-val">0%</span>' +
      '</div>' +
      '<input id="focus-ambient-' + channel.key + '" class="focus-ambient-slider" type="range" min="0" max="100" step="1" value="0" ' +
        'data-ambient-channel="' + channel.key + '" aria-label="' + html(label) + '">' +
    '</div>';
  }).join('');
  return '<section id="focus-ambient-popover" class="focus-ambient-popover" aria-label="' + html(t('focus.ambientTitle')) + '" hidden>' +
    '<div class="focus-ambient-head">' +
      '<div><h3 id="focus-ambient-heading">' + html(t('focus.ambientTitle')) + '</h3><p id="focus-ambient-status" class="study-muted"></p></div>' +
      '<button id="focus-ambient-mute" type="button" class="button focus-ambient-mute-btn" data-action="focus-ambient-mute" aria-pressed="false"></button>' +
    '</div>' +
    '<div class="focus-ambient-sliders">' + sliders + '</div>' +
  '</section>';
}

function parkingDrawerMarkup() {
  return '<section id="focus-parking-drawer" class="study-panel focus-parking-drawer" aria-labelledby="focus-parking-heading" hidden>' +
    '<div class="focus-parking-head">' +
      '<div>' +
        '<h2 id="focus-parking-heading">' + icon('sticky-note') + '<span>' + html(t('focus.parkingLotTitle')) + '</span></h2>' +
        '<p id="focus-parking-subtitle" class="study-muted">' + html(t('focus.parkingLotSubtitle')) + '</p>' +
      '</div>' +
      '<button type="button" class="icon-button" data-action="focus-toggle-parking" aria-label="' + html(t('common.close')) + '" title="' + html(t('common.close')) + '">' +
        icon('x') + '</button>' +
    '</div>' +
    '<form id="focus-parking-form" class="focus-parking-form">' +
      '<label for="focus-parking-input" class="sr-only">' + html(t('focus.parkingLotTitle')) + '</label>' +
      '<input id="focus-parking-input" name="text" type="text" maxlength="280" placeholder="' + html(t('focus.parkingLotPlaceholder')) + '" autocomplete="off">' +
      '<button id="focus-parking-submit" type="submit" class="button primary">' + icon('plus') + '<span>' + html(t('focus.parkingLotAdd')) + '</span></button>' +
    '</form>' +
    '<div id="focus-parking-list"></div>' +
  '</section>';
}

function studioMarkup() {
  return '<div id="focus-studio">' + pageHeading(t('focus.title'), '', {
    art: '<span class="page-icon tone-sage">' + icon('timer') + '</span>',
    controls: '<div class="focus-header-controls">' +
      '<div class="focus-ambient-wrap">' +
        '<button id="focus-ambient-toggle" type="button" class="button" data-action="focus-toggle-ambient" aria-expanded="false" aria-controls="focus-ambient-popover">' +
          icon('sliders-horizontal') + '<span id="focus-ambient-btn-label">' + html(t('focus.ambientTitle')) + '</span><span id="focus-ambient-dot" class="focus-active-dot" hidden></span></button>' +
        ambientPopoverMarkup() +
      '</div>' +
      '<button id="focus-parking-toggle" type="button" class="button" data-action="focus-toggle-parking" aria-expanded="false" aria-controls="focus-parking-drawer">' +
        icon('sticky-note') + '<span id="focus-parking-btn-label">' + html(t('focus.parkingLotTitle')) + '</span><span id="focus-parking-badge" class="focus-count-badge" hidden>0</span></button>' +
      '<button id="focus-pip" type="button" class="button" data-action="focus-pip" aria-pressed="false" title="PiP">' +
        icon('picture-in-picture-2') + '<span>PiP</span></button>' +
      '<button id="focus-zen" type="button" class="button" data-action="focus-zen" aria-pressed="false">' +
        icon('maximize') + '<span>Zen</span></button>' +
    '</div>',
  }) +
    parkingDrawerMarkup() +
    '<section class="focus-quote" aria-label="' + html(t('focus.quotesTitle')) + '"><span class="focus-quote-icon">' + icon('quote') +
    '</span><div id="focus-quote-text"></div><div class="focus-quote-actions">' +
    action(t('focus.nextQuote'), 'focus-next-quote', { glyph: 'arrow-right' }) +
    iconAction(t('focus.manageQuotes'), 'focus-manage-quotes', 'pencil') + '</div></section>' +
    '<div class="focus-grid"><section class="study-panel focus-timer" aria-labelledby="focus-timer-heading">' +
    '<div class="study-panel-heading"><h2 id="focus-timer-heading">' + html(t('focus.title')) + '</h2><span id="focus-phase" class="badge"></span></div>' +
    '<div class="focus-clock-face"><p id="focus-clock" role="timer" aria-label="' + html(t('focus.title')) + '"></p>' +
    '<p id="focus-cycle"></p><progress id="focus-progress" max="100" aria-label="' + html(t('focus.title')) + '"></progress></div>' +
    '<div id="focus-timer-actions" class="focus-timer-actions"></div>' +
    '<aside id="focus-break-card" class="focus-break-card" aria-label="' + html(t('focus.breakWellnessTitle')) + '" hidden></aside>' +
    '<div id="focus-setup" class="focus-setup"></div></section>' +
    '<section class="study-panel focus-media" aria-labelledby="focus-media-heading"><div class="study-panel-heading">' +
    '<h2 id="focus-media-heading">' + html(t('focus.playlistTitle')) + '</h2>' + action(t('focus.addVideo'), 'focus-video-add', { glyph: 'plus' }) +
    '</div><div class="focus-video-stage"><div id="focus-player-host"></div><div id="focus-video-placeholder"></div></div>' +
    '<div class="focus-video-meta"><div id="focus-playing"></div><div class="focus-sound">' +
    '<button type="button" class="icon-button" id="focus-mute" data-action="focus-mute" aria-label="' + html(t('focus.muteAll')) + '"></button>' +
    '<input id="focus-volume" aria-label="Volume" type="range" min="0" max="100" step="1"></div></div>' +
    '<p id="focus-player-status" role="status" hidden></p>' +
    '<div class="focus-queue-heading"><h3 id="focus-queue-title">' + html(t('focus.playlistTitle')) + '</h3><label><input id="focus-loop" type="checkbox"> <span id="focus-loop-label">' + html(t('focus.loop')) + '</span></label></div>' +
    '<div id="focus-queue"></div></section></div></div>';
}

function studySetup(data, state) {
  const disabled = state.id ? ' disabled' : '';
  const control = (id, label, options, extra = '') => '<label class="field"><span>' + html(label) + '</span><select id="focus-' +
    id + '"' + disabled + extra + '>' + options + '</select></label>';
  const custom = (field, label, minutes) => '<label class="field"><span>' + html(label) + '</span><input id="focus-' + field +
    '" type="number" min="1" max="1440" step="1" required value="' + minutes + '"' + disabled + '></label>';
  return control('method', t('focus.methodLabel'), Object.keys(methods).map(id => option(id, methodLabel(id), state.method)).join('')) +
    (state.method === 'custom' ? '<div class="focus-custom">' + custom('customFocus', t('focus.focusMin'), state.customFocus) +
      custom('customBreak', t('focus.breakMin'), state.customBreak) + '</div>' : '') +
    control('subject', t('focus.subjectLabel'), studySubjects(data.subjects, state.subjectId)) +
    control('task', t('form.taskOptional'), studyTasks(data.tasks, state.subjectId, state.taskId),
      !state.subjectId && !disabled ? ' disabled' : '') +
    (data.subjects.length ? '' : '<p class="study-muted">' + html(t('focus.chooseSubjectFirst')) + '</p>');
}

function formatParkedTime(iso) {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return '';
  return fmtTime(parsed);
}

export function createFocusStudio({ main, getData, mutate, notify }) {
  const quotesDialog = document.querySelector('#focus-quotes-dialog');
  const checkinDialog = document.querySelector('#focus-checkin-dialog');
  const checkinForm = document.querySelector('#focus-checkin-form');
  const miniTimerEl = document.querySelector('#global-mini-timer');
  const markup = new WeakMap();
  const player = createFocusPlayer(renderMedia, message => notify(message, true));
  const ambient = createAmbientMixer(() => {
    renderAmbient();
    renderMiniTimer(timer.state, lastReading);
    renderPipWindow(timer.state, lastReading);
  });

  let root;
  let quoteId;
  let zen = false;
  let fullscreen = false;
  let title = 'Study Desk';
  let setupKey = '';
  let ambientOpen = false;
  let parkingOpen = false;
  let breakTipIndex = 0;
  let lastPhase = 'focus';
  let activeCheckin = null;
  let checkinRating = null;
  let checkinSaving = false;
  let lastWorkspaceId = null;
  let lastReading = null;
  let pipWindow = null;
  let pipIsDocumentPip = false;
  let miniStructureReady = false;

  const timer = createStudyTimer({
    paint: renderTimer,
    onLog: (record, workspaceId) => mutate(() => request('/study-sessions', { method: 'POST', body: { ...record, workspaceId } }),
      t('focus.sessionLogged', { duration: durationLabel(record.durationMinutes) })),
    onComplete: openCheckinModal,
    notify,
  });

  function replace(element, content) {
    if (!element || markup.get(element) === content) return;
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

  function unresolvedParkingItems() {
    return (getData()?.parkingLot ?? []).filter(item => !item.resolved);
  }

  function renderCheckinRatings() {
    const container = checkinDialog?.querySelector('#focus-checkin-ratings');
    if (!container) return;
    container.innerHTML = ratingLabels().map((label, index) => {
      const score = index + 1;
      const selected = checkinRating === score;
      return '<button type="button" class="focus-rating-btn' + (selected ? ' is-selected' : '') +
        '" data-action="focus-checkin-rate" data-id="' + score + '" aria-pressed="' + selected + '" title="' + score + ' — ' + html(label) + '">' +
        '<strong>' + score + '</strong><span>' + html(label) + '</span></button>';
    }).join('');
  }

  function openCheckinModal(record) {
    if (!checkinDialog || !checkinForm) return;
    activeCheckin = record;
    checkinRating = null;
    const data = getData();
    const subject = data?.subjects.find(item => item.id === record.subjectId);
    const metaParts = [durationLabel(record.durationMinutes) + ' logged'];
    if (subject) metaParts.push(subject.name);
    const metaEl = checkinDialog.querySelector('#focus-checkin-meta');
    if (metaEl) metaEl.textContent = metaParts.join(' · ');

    const summaryInput = checkinForm.elements.summary;
    summaryInput.value = '';
    delete checkinForm.dataset.dirty;
    const errorEl = checkinDialog.querySelector('#focus-checkin-error');
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }

    const parkedCount = unresolvedParkingItems().length;
    const hintEl = checkinDialog.querySelector('#focus-checkin-parking-hint');
    if (hintEl) {
      if (parkedCount > 0) {
        hintEl.textContent = t('focus.checkinParkingHint', { count: parkedCount });
        hintEl.hidden = false;
      } else {
        hintEl.hidden = true;
      }
    }

    renderCheckinRatings();
    if (!checkinDialog.open) checkinDialog.showModal();
    refreshIcons();
    setTimeout(() => summaryInput.focus(), 0);
  }

  function closeCheckinModal() {
    if (!checkinDialog || checkinSaving) return;
    activeCheckin = null;
    checkinRating = null;
    if (checkinForm) delete checkinForm.dataset.dirty;
    if (checkinDialog.open) checkinDialog.close();
  }

  function renderBreakCard(phase) {
    if (!root) return;
    const card = root.querySelector('#focus-break-card');
    if (!card) return;
    const isBreak = phase === 'break' || phase === 'longBreak';
    card.hidden = !isBreak;
    if (!isBreak) return;
    const prompt = breakPrompts[breakTipIndex % breakPrompts.length];
    const parkedCount = unresolvedParkingItems().length;
    const phaseLabel = phase === 'longBreak' ? t('focus.phaseLongBreak') : t('focus.phaseBreak');
    const pCat = t('focus.prompt.' + prompt.id + '.cat');
    const pTitle = t('focus.prompt.' + prompt.id + '.title');
    const pDesc = t('focus.prompt.' + prompt.id + '.desc');
    replace(card,
      '<div class="focus-break-top">' +
        '<span class="focus-break-icon">' + icon(prompt.icon) + '</span>' +
        '<div class="focus-break-copy">' +
          '<div class="focus-break-meta">' +
            '<span class="badge tone-sage">' + html(phaseLabel) + '</span>' +
            '<span class="study-muted">' + html(pCat) + '</span>' +
          '</div>' +
          '<h3>' + html(pTitle) + '</h3>' +
          '<p>' + html(pDesc) + '</p>' +
        '</div>' +
      '</div>' +
      '<div class="focus-break-actions">' +
        (parkedCount > 0
          ? '<button type="button" class="button" data-action="focus-open-parking">' + icon('sticky-note') +
            '<span>' + html(t('focus.parkingLotTitle')) + ' (' + parkedCount + ')</span></button>'
          : '') +
        action(t('focus.anotherPrompt'), 'focus-next-break-tip', { glyph: 'arrow-right' }) +
      '</div>'
    );
  }

  function renderAmbient() {
    if (!root) return;
    const toggle = root.querySelector('#focus-ambient-toggle');
    const dot = root.querySelector('#focus-ambient-dot');
    const popover = root.querySelector('#focus-ambient-popover');
    const muteBtn = root.querySelector('#focus-ambient-mute');
    const statusEl = root.querySelector('#focus-ambient-status');
    if (!toggle || !popover || !muteBtn) return;

    toggle.setAttribute('aria-expanded', String(ambientOpen));
    toggle.classList.toggle('is-active', ambient.playing || ambientOpen);
    if (dot) dot.hidden = !ambient.playing;
    popover.hidden = !ambientOpen;

    const volumes = ambient.volumes;
    for (const { key } of ambientChannels) {
      const slider = root.querySelector('#focus-ambient-' + key);
      const readout = root.querySelector('#focus-ambient-val-' + key);
      if (slider && document.activeElement !== slider) slider.value = String(volumes[key]);
      if (readout) readout.textContent = volumes[key] + '%';
    }

    const showUnmute = ambient.muted || ambient.standby;
    const muteLabel = ambient.standby ? t('focus.start') : (ambient.muted ? t('focus.unmuteAll') : t('focus.muteAll'));
    muteBtn.setAttribute('aria-pressed', String(ambient.muted));
    muteBtn.setAttribute('aria-label', muteLabel);
    replace(muteBtn, icon(showUnmute ? 'volume-x' : 'volume-2') + '<span>' + html(muteLabel) + '</span>');

    if (statusEl) {
      statusEl.textContent = t('focus.ambientTitle');
    }
  }

  function renderParkingLot() {
    if (!root) return;
    const data = getData();
    const items = data?.parkingLot ?? [];
    const activeItems = items.filter(item => !item.resolved).slice().reverse();
    const resolvedItems = items.filter(item => item.resolved).slice().reverse();

    const toggle = root.querySelector('#focus-parking-toggle');
    const badge = root.querySelector('#focus-parking-badge');
    const drawer = root.querySelector('#focus-parking-drawer');
    if (toggle) {
      toggle.setAttribute('aria-expanded', String(parkingOpen));
      toggle.classList.toggle('is-active', parkingOpen);
    }
    if (badge) {
      badge.textContent = String(activeItems.length);
      badge.hidden = activeItems.length === 0;
    }
    if (drawer) drawer.hidden = !parkingOpen;

    const listEl = root.querySelector('#focus-parking-list');
    if (!listEl) return;

    const activeMarkup = activeItems.length
      ? '<ul class="focus-parking-items">' + activeItems.map(item =>
        '<li class="focus-parking-item">' +
          '<div class="focus-parking-text"><span>' + html(item.text) + '</span>' +
            (item.createdAt ? '<small>' + html(formatParkedTime(item.createdAt)) + '</small>' : '') +
          '</div>' +
          '<div class="focus-parking-actions">' +
            '<button type="button" class="button focus-parking-inbox-btn" data-action="focus-parking-inbox" data-id="' + html(item.id) + '" title="' + html(t('focus.parkingSendInbox')) + '">' +
              icon('inbox') + '<span>' + html(t('focus.parkingSendInbox')) + '</span></button>' +
            iconAction(t('focus.parkingArchive'), 'focus-parking-resolve', 'check', item.id) +
            iconAction(t('focus.parkingDismiss'), 'focus-parking-delete', 'trash-2', item.id) +
          '</div>' +
        '</li>'
      ).join('') + '</ul>'
      : '<p class="study-muted focus-parking-empty">' + html(t('focus.parkingLotEmpty')) + '</p>';

    const archivedMarkup = resolvedItems.length
      ? '<details class="focus-parking-archived"><summary><span>' + html(t('focus.parkingArchivedCount', { count: resolvedItems.length })) + '</span></summary>' +
          '<ul class="focus-parking-items is-archived">' + resolvedItems.map(item =>
          '<li class="focus-parking-item is-resolved">' +
            '<div class="focus-parking-text"><span>' + html(item.text) + '</span></div>' +
            '<div class="focus-parking-actions">' +
              iconAction(t('common.restore'), 'focus-parking-unresolve', 'rotate-ccw', item.id) +
              iconAction(t('focus.parkingDeletePerm'), 'focus-parking-delete', 'trash-2', item.id) +
            '</div>' +
          '</li>'
        ).join('') + '</ul>' +
        '<div class="focus-parking-archived-footer">' +
          '<button type="button" class="text-link focus-parking-clear" data-action="focus-parking-clear-resolved">' + html(t('focus.parkingClearArchived')) + '</button>' +
        '</div></details>'
      : '';

    replace(listEl, activeMarkup + archivedMarkup);
  }

  function phaseDisplay(state, reading) {
    if (reading?.countingUp) return t('focus.phaseStopwatch');
    return { focus: t('focus.phaseFocus'), break: t('focus.phaseBreak'), longBreak: t('focus.phaseLongBreak') }[state.phase] || t('focus.phaseFocus');
  }

  function linkedTargetInfo(state) {
    const data = getData();
    const subject = data?.subjects?.find(item => item.id === state.subjectId) || null;
    const task = state.taskId ? (data?.tasks?.find(item => item.id === state.taskId) || null) : null;
    const tone = subject && Object.hasOwn(colors, subject.color) ? subject.color : 'sage';
    return { subject, task, tone };
  }

  function ensureMiniTimerStructure() {
    if (!miniTimerEl || miniStructureReady) return;
    miniTimerEl.innerHTML =
      '<div class="mini-timer-main">' +
        '<div class="mini-timer-info">' +
          '<span id="mini-timer-dot" class="mini-timer-dot tone-sage" aria-hidden="true"></span>' +
          '<div class="mini-timer-copy">' +
            '<div class="mini-timer-top">' +
              '<span id="mini-timer-phase" class="mini-timer-phase">Focus</span>' +
              '<span id="mini-timer-subject" class="mini-timer-subject"></span>' +
            '</div>' +
            '<strong id="mini-timer-clock" class="mini-timer-clock" role="timer" aria-label="Active focus timer">00:00</strong>' +
          '</div>' +
        '</div>' +
        '<div class="mini-timer-actions">' +
          '<button id="mini-timer-toggle" type="button" class="icon-button mini-timer-play" data-action="focus-mini-toggle" aria-label="Pause timer" title="Pause timer"></button>' +
          '<button id="mini-timer-ambient" type="button" class="icon-button mini-timer-ambient" data-action="focus-ambient-mute" aria-label="Toggle ambient audio" title="Toggle ambient audio"></button>' +
          '<button id="mini-timer-return" type="button" class="button compact-btn mini-timer-return" data-action="focus-mini-return" title="Return to Focus Studio">' +
            icon('timer') + '<span>Focus</span></button>' +
        '</div>' +
      '</div>' +
      '<div id="mini-timer-progress" class="mini-timer-progress" aria-hidden="true"><span></span></div>';
    miniStructureReady = true;
    refreshIcons();
  }

  function renderMiniTimer(state, reading) {
    if (!miniTimerEl || !reading) return;
    const visible = Boolean(state.id && !root);
    miniTimerEl.hidden = !visible;
    document.body.classList.toggle('has-mini-timer', visible);
    if (!visible) return;
    ensureMiniTimerStructure();

    const { subject, task, tone } = linkedTargetInfo(state);
    const phase = phaseDisplay(state, reading);
    miniTimerEl.classList.toggle('is-paused', !reading.running);
    miniTimerEl.classList.toggle('is-break', state.phase !== 'focus');

    const dot = miniTimerEl.querySelector('#mini-timer-dot');
    if (dot) dot.className = 'mini-timer-dot tone-' + tone + (reading.running ? ' is-pulsing' : '');
    const phaseEl = miniTimerEl.querySelector('#mini-timer-phase');
    if (phaseEl && phaseEl.textContent !== phase) phaseEl.textContent = phase;
    const subjectEl = miniTimerEl.querySelector('#mini-timer-subject');
    const targetLabel = task ? task.title : (subject ? subject.name : 'Focus session');
    if (subjectEl && subjectEl.textContent !== targetLabel) {
      subjectEl.textContent = targetLabel;
      subjectEl.title = subject && task ? subject.name + ' · ' + task.title : targetLabel;
    }
    const clockEl = miniTimerEl.querySelector('#mini-timer-clock');
    if (clockEl && clockEl.textContent !== reading.clock) clockEl.textContent = reading.clock;

    const progressWrap = miniTimerEl.querySelector('#mini-timer-progress');
    if (progressWrap) {
      progressWrap.hidden = reading.countingUp;
      const bar = progressWrap.firstElementChild;
      if (bar) bar.style.width = reading.progress.toFixed(1) + '%';
    }

    const playBtn = miniTimerEl.querySelector('#mini-timer-toggle');
    if (playBtn) {
      const label = reading.running ? t('focus.pause') : t('focus.resume');
      playBtn.setAttribute('aria-label', label);
      playBtn.title = label;
      replace(playBtn, icon(reading.running ? 'pause' : 'play'));
    }

    const retBtn = miniTimerEl.querySelector('#mini-timer-return');
    if (retBtn) {
      retBtn.title = t('focus.miniReturn');
      const span = retBtn.querySelector('span');
      if (span) span.textContent = t('focus.phaseFocus');
    }

    const ambBtn = miniTimerEl.querySelector('#mini-timer-ambient');
    if (ambBtn) {
      const mutedOrOff = !ambient.playing;
      const ambLabel = ambient.playing ? t('focus.muteAll') : t('focus.unmuteAll');
      ambBtn.classList.toggle('is-ambient-on', ambient.playing);
      ambBtn.setAttribute('aria-pressed', String(ambient.playing));
      ambBtn.setAttribute('aria-label', ambLabel);
      ambBtn.title = ambLabel;
      ambBtn.hidden = !ambient.hasSavedMix && !ambient.playing;
      replace(ambBtn, icon(mutedOrOff ? 'volume-x' : 'volume-2'));
    }
  }

  function pipThemeStyleBlock() {
    const cs = getComputedStyle(document.documentElement);
    const pick = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
    const font = pick('--font-body', 'Inter, system-ui, sans-serif');
    return `
      :root {
        --canvas: ${pick('--canvas', '#fbfaf7')};
        --surface: ${pick('--surface', '#fffefa')};
        --border: ${pick('--border', '#e8e5db')};
        --strong-border: ${pick('--strong-border', '#d9d6ca')};
        --text: ${pick('--text', '#252820')};
        --muted: ${pick('--muted', '#66695f')};
        --hover: ${pick('--hover', '#f2f0e9')};
        --active: ${pick('--active', '#e8eddf')};
        --accent: ${pick('--accent', '#40533b')};
        --primary: ${pick('--primary', '#40533b')};
        --primary-hover: ${pick('--primary-hover', '#33462f')};
        --primary-text: ${pick('--primary-text', '#fff')};
        --focus: ${pick('--focus', '#6e8a63')};
      }
      * { box-sizing: border-box; margin: 0; }
      html, body { height: 100%; }
      body {
        font-family: ${font};
        background: var(--canvas);
        color: var(--text);
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 14px 16px;
        gap: 10px;
        user-select: none;
      }
      .pip-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .pip-target { display: flex; align-items: center; gap: 7px; min-width: 0; font-size: 12px; font-weight: 640; color: var(--muted); }
      .pip-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--focus); flex: 0 0 auto; }
      .pip-target span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .pip-phase {
        padding: 2px 8px; border-radius: 99px; background: var(--active); color: var(--accent);
        font-size: 11px; font-weight: 700; white-space: nowrap;
      }
      .pip-clock-wrap {
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        gap: 8px; flex: 1; padding: 8px; border-radius: 10px;
        background: var(--surface); border: 1px solid var(--border);
      }
      .pip-clock {
        font-size: clamp(36px, 14vw, 52px); font-weight: 740; letter-spacing: -.06em;
        font-variant-numeric: tabular-nums; line-height: 1; color: var(--accent);
      }
      .pip-track { width: 100%; max-width: 220px; height: 5px; border-radius: 99px; background: var(--hover); overflow: hidden; }
      .pip-track span { display: block; height: 100%; background: var(--focus); border-radius: inherit; transition: width .2s linear; }
      .pip-actions { display: flex; align-items: center; gap: 6px; }
      .pip-btn {
        flex: 1; min-height: 32px; padding: 5px 10px; border-radius: 7px;
        border: 1px solid var(--strong-border); background: var(--surface); color: var(--text);
        font: inherit; font-size: 12px; font-weight: 660; cursor: pointer; white-space: nowrap;
      }
      .pip-btn:hover { background: var(--hover); }
      .pip-btn.primary { background: var(--primary); border-color: var(--primary); color: var(--primary-text); }
      .pip-btn.primary:hover { background: var(--primary-hover); }
      .pip-btn.active { background: var(--active); border-color: var(--focus); color: var(--accent); }
      [hidden] { display: none !important; }
    `;
  }

  function updatePipButton() {
    const btn = root?.querySelector('#focus-pip');
    if (!btn) return;
    const isOpen = Boolean(pipWindow && !pipWindow.closed);
    btn.setAttribute('aria-pressed', String(isOpen));
    btn.classList.toggle('is-active', isOpen);
    replace(btn, icon('picture-in-picture-2') + '<span>' + (isOpen ? 'Close PiP' : 'Pop Out (PiP)') + '</span>');
  }

  function syncPipStyles() {
    if (!pipWindow || pipWindow.closed) return;
    const styleEl = pipWindow.document.getElementById('pip-theme-style');
    if (styleEl) styleEl.textContent = pipThemeStyleBlock();
  }

  function renderPipWindow(state, reading) {
    if (!pipWindow || pipWindow.closed || !reading) return;
    const doc = pipWindow.document;
    const { subject, task } = linkedTargetInfo(state);
    const phase = phaseDisplay(state, reading);
    const label = task ? task.title : (subject ? subject.name : 'Study Desk');

    const titleText = reading.running ? reading.clock + ' · ' + phase : 'Study Desk · Focus Timer';
    if (doc.title !== titleText) doc.title = titleText;
    const targetEl = doc.getElementById('pip-target-name');
    if (targetEl && targetEl.textContent !== label) targetEl.textContent = label;
    const phaseEl = doc.getElementById('pip-phase');
    if (phaseEl && phaseEl.textContent !== phase) phaseEl.textContent = phase;
    const clockEl = doc.getElementById('pip-clock');
    if (clockEl && clockEl.textContent !== reading.clock) clockEl.textContent = reading.clock;
    const track = doc.getElementById('pip-track');
    const fill = doc.getElementById('pip-fill');
    if (track && fill) {
      track.hidden = reading.countingUp;
      fill.style.width = reading.progress.toFixed(1) + '%';
    }
    const toggleBtn = doc.getElementById('pip-toggle');
    if (toggleBtn) {
      const nextText = reading.running ? t('focus.pause') : (reading.engaged ? t('focus.resume') : t('focus.start'));
      if (toggleBtn.textContent !== nextText) toggleBtn.textContent = nextText;
    }
    const ambBtn = doc.getElementById('pip-ambient');
    if (ambBtn) {
      ambBtn.hidden = !ambient.hasSavedMix && !ambient.playing;
      ambBtn.classList.toggle('active', ambient.playing);
      const ambText = ambient.playing ? t('focus.muteAll') : t('focus.ambientTitle');
      if (ambBtn.textContent !== ambText) ambBtn.textContent = ambText;
    }
  }

  function mountPipDocument(win) {
    const doc = win.document;
    doc.title = 'Study Desk · Focus Timer';
    doc.head.innerHTML = '<meta charset="utf-8"><style id="pip-theme-style">' + pipThemeStyleBlock() + '</style>';
    doc.body.innerHTML =
      '<div class="pip-head">' +
        '<div class="pip-target"><span class="pip-dot"></span><span id="pip-target-name">Study Desk</span></div>' +
        '<span id="pip-phase" class="pip-phase">Focus</span>' +
      '</div>' +
      '<div class="pip-clock-wrap">' +
        '<div id="pip-clock" class="pip-clock" role="timer">25:00</div>' +
        '<div id="pip-track" class="pip-track"><span id="pip-fill" style="width:0%"></span></div>' +
      '</div>' +
      '<div class="pip-actions">' +
        '<button id="pip-toggle" type="button" class="pip-btn primary">Start</button>' +
        '<button id="pip-ambient" type="button" class="pip-btn" hidden>Ambient</button>' +
        '<button id="pip-return" type="button" class="pip-btn">Open App</button>' +
      '</div>';

    doc.getElementById('pip-toggle')?.addEventListener('click', () => {
      timer.control(timer.state.startedAt !== null ? 'pause' : 'start');
    });
    doc.getElementById('pip-ambient')?.addEventListener('click', () => {
      ambient.toggleMute();
    });
    doc.getElementById('pip-return')?.addEventListener('click', () => {
      window.focus();
      if (location.hash !== '#/focus') location.hash = '#/focus';
    });
  }

  async function togglePip() {
    if (pipWindow && !pipWindow.closed) {
      pipWindow.close();
      pipWindow = null;
      pipIsDocumentPip = false;
      updatePipButton();
      return;
    }
    try {
      if ('documentPictureInPicture' in window && typeof window.documentPictureInPicture?.requestWindow === 'function') {
        pipWindow = await window.documentPictureInPicture.requestWindow({ width: 320, height: 196 });
        pipIsDocumentPip = true;
      } else {
        const popup = window.open('', 'study-desk-pip-timer', 'popup=yes,width=332,height=212,resizable=yes');
        if (!popup) {
          notify('Allow pop-ups to open the floating timer window.', true);
          return;
        }
        pipWindow = popup;
        pipIsDocumentPip = false;
      }
      mountPipDocument(pipWindow);
      const onClose = () => {
        pipWindow = null;
        pipIsDocumentPip = false;
        updatePipButton();
      };
      pipWindow.addEventListener(pipIsDocumentPip ? 'pagehide' : 'beforeunload', onClose);
      updatePipButton();
      timer.tick();
    } catch (error) {
      pipWindow = null;
      pipIsDocumentPip = false;
      updatePipButton();
      notify(error?.message || 'Could not open Picture-in-Picture timer.', true);
    }
  }

  function renderTimer(state, reading) {
    lastReading = reading;
    const tabTitle = reading.running ? reading.clock + ' • ' + (state.phase === 'focus' ? t('focus.phaseFocus') : t('focus.phaseBreak')) : title;
    if (document.title !== tabTitle) document.title = tabTitle;
    renderMiniTimer(state, reading);
    renderPipWindow(state, reading);
    if (!root || !getData()) return;

    const isBreak = state.phase === 'break' || state.phase === 'longBreak';
    if (isBreak && lastPhase === 'focus') {
      breakTipIndex = (breakTipIndex + 1) % breakPrompts.length;
    }
    lastPhase = state.phase;

    const phase = phaseDisplay(state, reading);
    const phaseName = root.querySelector('#focus-phase');
    if (phaseName.textContent !== phase) phaseName.textContent = phase;
    const clock = root.querySelector('#focus-clock');
    if (clock.textContent !== reading.clock) clock.textContent = reading.clock;
    const cycle = root.querySelector('#focus-cycle');
    const cycleLabel = state.method === 'pomodoro' ?
      (state.phase === 'focus' ? state.cycles + 1 : state.cycles || (state.phase === 'longBreak' ? 4 : 1)) + ' / 4' :
      phase;
    if (cycle.textContent !== cycleLabel) cycle.textContent = cycleLabel;
    const progress = root.querySelector('#focus-progress');
    progress.hidden = reading.countingUp;
    progress.value = reading.progress;
    const primary = reading.running ? [t('focus.pause'), 'pause', 'pause'] : [reading.engaged ? t('focus.resume') : t('focus.start'), 'start', 'play'];
    const primaryButton = '<button id="focus-primary" type="button" class="button primary" data-action="focus-timer" data-id="' +
      primary[1] + '">' + icon(primary[2]) + '<span>' + html(primary[0]) + '</span></button>';
    const secondary = reading.countingUp ?
      (reading.engaged ? action(t('focus.finishAndLog'), 'focus-timer', { id: 'finish', glyph: 'check' }) : '') :
      action(t('focus.skipBreak'), 'focus-timer', { id: 'skip', glyph: 'skip-forward' });
    replace(root.querySelector('#focus-timer-actions'), primaryButton +
      action(t('focus.reset'), 'focus-timer', { id: 'reset', glyph: 'refresh-cw' }) + secondary);
    renderBreakCard(state.phase);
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
      action(t('focus.start'), 'focus-video-play', { style: 'focus-play-button' }) :
      '<span class="focus-play-disc">' + icon('video') + '</span><p>' + html(t('focus.addVideo')) + '</p>');
    replace(root.querySelector('#focus-playing'), selected ?
      '<strong>' + html(selected.title) + '</strong><a href="' + html(selected.url) + '" target="_blank" rel="noopener noreferrer">YouTube ' +
      icon('external-link') + '</a>' : '');
    const record = root.querySelector('#focus-player-status');
    record.hidden = !player.status;
    record.textContent = player.status;
    const mute = root.querySelector('#focus-mute');
    mute.setAttribute('aria-label', settings.muted ? t('focus.unmuteAll') : t('focus.muteAll'));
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
          (index ? iconAction(t('roadmap.moveUp'), 'focus-video-up', 'chevron-up', item.id) : '') +
          (index < list.length - 1 ? iconAction(t('roadmap.moveDown'), 'focus-video-down', 'chevron-down', item.id) : '') +
          iconAction(t('focus.editVideo'), 'focus-video-edit', 'pencil', item.id) +
          iconAction(t('focus.removeVideo', { title: item.title }), 'focus-video-delete', 'trash-2', item.id) + '</div></li>';
      }).join('') + '</ol>' : '<p class="study-muted">' + html(t('focus.addVideo')) + '</p>');
  }

  function renderQuotes() {
    const quotes = getData().focus.quotes;
    const quote = quotes.find(item => item.id === quoteId) || quotes[0];
    quoteId = quote?.id;
    replace(root.querySelector('#focus-quote-text'), quote ? '<blockquote>' + html(quote.text) + '</blockquote>' +
      (quote.author ? '<p>' + html(quote.author) + '</p>' : '') : '<p>' + html(t('focus.addQuote')) + '</p>');
    root.querySelector('[data-action="focus-next-quote"]').disabled = quotes.length < 2;
    if (quotesDialog.open) replace(quotesDialog.querySelector('#focus-quote-list'), quotes.length ?
      '<ul class="focus-quote-list">' + quotes.map(item => '<li><div><p>' + html(item.text) + '</p>' +
        (item.author ? '<small>' + html(item.author) + '</small>' : '') + '</div><div class="focus-item-actions">' +
        iconAction(t('focus.editQuote'), 'focus-quote-edit', 'pencil', item.id) +
        iconAction(t('focus.deleteQuote'), 'focus-quote-delete', 'trash-2', item.id) + '</div></li>').join('') + '</ul>' :
      '<p class="study-muted">' + html(t('focus.addQuote')) + '</p>');
  }

  function patch(path, method, body, message = t('toast.settingsSaved')) {
    return mutate(() => request('/focus' + path, { method, body }), message);
  }

  function edit(collection, item) {
    const isQuote = collection === 'quotes';
    const label = isQuote ? 'quote' : 'video';
    openEditor({
      title: isQuote ? (item ? t('focus.editQuote') : t('focus.addQuote')) : (item ? t('focus.editVideo') : t('focus.addVideo')),
      submit: item ? t('common.saveChanges') : (isQuote ? t('focus.addQuote') : t('focus.addVideo')),
      content: isQuote ? quoteForm(item) : videoForm(item),
      focusAfterClose: () => (isQuote ? quotesDialog : root)?.querySelector('[data-action="focus-' + label + '-add"]'),
      onSubmit: form => patch('/' + collection + (item ? '/' + item.id : ''), item ? 'PATCH' : 'POST',
        Object.fromEntries(form), isQuote ? (item ? t('focus.quoteSaved') : t('focus.quoteAdded')) : (item ? t('focus.videoSaved') : t('focus.videoAdded'))),
    });
  }

  function remove(collection, id) {
    const isQuote = collection === 'quotes';
    const label = isQuote ? 'quote' : 'video';
    const item = getData().focus[collection].find(record => record.id === id);
    if (!item) return;
    openEditor({
      title: isQuote ? t('focus.deleteQuote') : t('common.remove'), danger: true, submit: t('common.remove'),
      content: '<p class="dialog-note full-field">' + html(item.text || item.title) + '</p>',
      focusAfterClose: () => (isQuote ? quotesDialog : root)?.querySelector('[data-action="focus-' + label + '-add"]'),
      onSubmit: () => patch('/' + collection + '/' + id, 'DELETE', undefined, isQuote ? t('focus.quoteRemoved') : t('focus.videoRemoved')),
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

  async function submitParkingThought(form) {
    const input = form.elements.text;
    const text = input.value.trim();
    if (!text || form.dataset.saving) return;
    form.dataset.saving = 'true';
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      await mutate(() => request('/parking-lot', { method: 'POST', body: { text } }), t('focus.thoughtParked'), () => {
        input.value = '';
        delete form.dataset.dirty;
      });
      root?.querySelector('#focus-parking-input')?.focus();
    } catch (error) {
      notify(error.message, true);
    } finally {
      delete form.dataset.saving;
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  async function submitCheckin(event) {
    event.preventDefault();
    if (checkinSaving || !activeCheckin) return;
    const summary = checkinForm.elements.summary.value.trim();
    const focusRating = checkinRating;
    if (!summary && focusRating === null) {
      closeCheckinModal();
      return;
    }
    const sessionId = activeCheckin.id;
    checkinSaving = true;
    const buttons = [...checkinForm.querySelectorAll('button')];
    buttons.forEach(btn => { btn.disabled = true; });
    const errorEl = checkinDialog.querySelector('#focus-checkin-error');
    if (errorEl) errorEl.hidden = true;
    try {
      const updatedPending = timer.annotatePending(sessionId, { summary, focusRating });
      if (updatedPending) {
        notify(t('focus.checkinSaved'));
      } else {
        await mutate(() => request('/study-sessions/' + sessionId, {
          method: 'PATCH',
          body: { summary, focusRating },
        }), t('focus.checkinSaved'));
      }
      checkinSaving = false;
      closeCheckinModal();
    } catch (error) {
      notify(error.message, true);
      if (errorEl) {
        errorEl.textContent = error.message;
        errorEl.hidden = false;
      }
    } finally {
      buttons.forEach(btn => { btn.disabled = false; });
      checkinSaving = false;
    }
  }

  checkinForm?.addEventListener('submit', submitCheckin);
  checkinDialog?.addEventListener('cancel', event => {
    if (checkinSaving) event.preventDefault();
    else {
      activeCheckin = null;
      checkinRating = null;
      if (checkinForm) delete checkinForm.dataset.dirty;
    }
  });
  checkinDialog?.addEventListener('click', event => {
    if (event.target === checkinDialog && !checkinSaving) closeCheckinModal();
  });

  document.addEventListener('submit', event => {
    if (event.target.id === 'focus-parking-form') {
      event.preventDefault();
      void submitParkingThought(event.target);
    }
  });

  document.addEventListener('click', event => {
    if (!ambientOpen || !root) return;
    const wrap = root.querySelector('.focus-ambient-wrap');
    if (wrap && !wrap.contains(event.target)) {
      ambientOpen = false;
      renderAmbient();
    }
  });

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
    if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (ambientOpen) {
      ambientOpen = false;
      renderAmbient();
      root?.querySelector('#focus-ambient-toggle')?.focus();
      return;
    }
    if (parkingOpen) {
      parkingOpen = false;
      renderParkingLot();
      root?.querySelector('#focus-parking-toggle')?.focus();
      return;
    }
    if (zen && !fullscreen) setZen(false);
  });

  return {
    useWorkspace(id) {
      if (lastWorkspaceId && lastWorkspaceId !== id) {
        ambient.destroy();
      }
      lastWorkspaceId = id;
      timer.useWorkspace(id);
      const volumes = getData()?.settings?.ambientVolumes;
      if (volumes) ambient.sync(volumes);
    },
    syncTheme: syncPipStyles,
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
      } else {
        // Sync static Focus Studio labels in-place on language switch without disturbing timer or audio.
        const set = (sel, key) => { const el = root.querySelector(sel); if (el) el.textContent = t(key); };
        set('.page-heading h1', 'focus.title');
        set('#focus-ambient-btn-label', 'focus.ambientTitle');
        set('#focus-ambient-heading', 'focus.ambientTitle');
        set('#focus-parking-btn-label', 'focus.parkingLotTitle');
        set('#focus-parking-heading span', 'focus.parkingLotTitle');
        set('#focus-parking-subtitle', 'focus.parkingLotSubtitle');
        set('#focus-parking-submit span', 'focus.parkingLotAdd');
        set('#focus-timer-heading', 'focus.title');
        set('#focus-media-heading', 'focus.playlistTitle');
        set('#focus-queue-title', 'focus.playlistTitle');
        set('#focus-loop-label', 'focus.loop');
        const pInput = root.querySelector('#focus-parking-input');
        if (pInput) pInput.placeholder = t('focus.parkingLotPlaceholder');
        const nextQuoteBtn = root.querySelector('[data-action="focus-next-quote"] span');
        if (nextQuoteBtn) nextQuoteBtn.textContent = t('focus.nextQuote');
        const addVideoBtn = root.querySelector('[data-action="focus-video-add"] span');
        if (addVideoBtn) addVideoBtn.textContent = t('focus.addVideo');
        for (const [k, key] of Object.entries(ambientChannelKey)) {
          const el = root.querySelector('[data-ambient-label="' + k + '"]');
          if (el) el.textContent = t(key);
        }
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
      ambient.sync(data.settings?.ambientVolumes);
      renderMedia();
      renderQuotes();
      renderAmbient();
      renderParkingLot();
      updatePipButton();
      timer.tick();
    },
    leave() {
      if (!root) {
        if (lastReading) renderMiniTimer(timer.state, lastReading);
        return;
      }
      if (quotesDialog.open) quotesDialog.close();
      // Keep the global timer and Web Audio ambient mixer alive across all pages!
      ambientOpen = false;
      parkingOpen = false;
      player.detach();
      setZen(false);
      if (fullscreen) void document.exitFullscreen?.().catch(() => {});
      root = undefined;
      timer.tick();
    },
    change(target) {
      if (target.dataset?.ambientChannel) {
        const key = target.dataset.ambientChannel;
        ambient.setVolume(key, Number(target.value));
        return mutate(() => request('/settings', {
          method: 'PATCH',
          body: { ambientVolumes: ambient.volumes },
        }));
      }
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
      if (target.id === 'focus-volume') {
        player.applyAudio({ ...getData().focus, volume: Number(target.value) });
      } else if (target.dataset?.ambientChannel) {
        ambient.setVolume(target.dataset.ambientChannel, Number(target.value));
      } else if (target.id === 'focus-parking-input' && !target.value.trim()) {
        delete target.form?.dataset.dirty;
      }
    },
    actions: {
      'focus-zen': toggleZen,
      'focus-pip': togglePip,
      'focus-mini-toggle': () => {
        timer.control(timer.state.startedAt !== null ? 'pause' : 'start');
      },
      'focus-mini-return': () => {
        location.hash = '#/focus';
      },
      'focus-toggle-ambient': () => {
        ambientOpen = !ambientOpen;
        renderAmbient();
      },
      'focus-ambient-mute': () => {
        ambient.toggleMute();
      },
      'focus-toggle-parking': () => {
        parkingOpen = !parkingOpen;
        renderParkingLot();
        if (parkingOpen) root?.querySelector('#focus-parking-input')?.focus();
      },
      'focus-open-parking': () => {
        parkingOpen = true;
        renderParkingLot();
        root?.querySelector('#focus-parking-input')?.focus();
      },
      'focus-parking-inbox': id => mutate(() => request('/parking-lot/' + id + '/send-to-inbox', { method: 'POST' }), t('focus.thoughtSentToInbox')),
      'focus-parking-resolve': id => mutate(() => request('/parking-lot/' + id, { method: 'PATCH', body: { resolved: true } }), t('focus.parkingArchive')),
      'focus-parking-unresolve': id => mutate(() => request('/parking-lot/' + id, { method: 'PATCH', body: { resolved: false } }), t('common.restore')),
      'focus-parking-delete': id => mutate(() => request('/parking-lot/' + id, { method: 'DELETE' }), t('focus.thoughtDismissed')),
      'focus-parking-clear-resolved': () => mutate(() => request('/parking-lot?resolved=true', { method: 'DELETE' }), t('focus.archivedCleared')),
      'focus-next-break-tip': () => {
        breakTipIndex = (breakTipIndex + 1) % breakPrompts.length;
        renderBreakCard(timer.state.phase);
      },
      'focus-checkin-rate': score => {
        const value = Number(score);
        checkinRating = checkinRating === value ? null : value;
        renderCheckinRatings();
      },
      'focus-checkin-skip': closeCheckinModal,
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
