import { request } from './api.js';
import { getLocale, t } from './i18n.js';
import {
  coverGradientCss, coverGradients, fontFamilies, fontFamilyMeta,
  isPresetCover, isUploadedCover, presetForLegacyTheme, themeModeForPreset,
  themePresetMeta, themePresets,
} from './theme-xp-model.js';
import { html, icon, refreshIcons } from './ui.js';

const themeMetaColors = {
  'warm-paper': '#fbfaf7',
  'notion-dark': '#191919',
  nord: '#2e3440',
  forest: '#151d19',
};

export function resolveAppearance(settings = {}) {
  const preset = themePresets.includes(settings.themePreset)
    ? settings.themePreset
    : presetForLegacyTheme(settings.theme);
  const mode = themeModeForPreset(preset);
  const font = fontFamilies.includes(settings.fontFamily) ? settings.fontFamily : 'sans';
  return { preset, mode, font };
}

export function applyAppearance(settings = {}) {
  const { preset, mode, font } = resolveAppearance(settings);
  document.documentElement.dataset.theme = mode;
  document.documentElement.dataset.themePreset = preset;
  document.documentElement.dataset.font = font;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = themeMetaColors[preset] || '#fbfaf7';
  return { preset, mode, font };
}

export function subjectCoverStyle(subject) {
  if (!subject?.coverImage) return null;
  if (isPresetCover(subject.coverImage)) {
    return { kind: 'gradient', css: coverGradientCss(subject.coverImage) };
  }
  if (isUploadedCover(subject.coverImage)) {
    return {
      kind: 'image',
      url: '/api/subjects/' + encodeURIComponent(subject.id) + '/cover?v=' + encodeURIComponent(subject.coverImage),
    };
  }
  return null;
}

export function subjectCoverBanner(subject) {
  const cover = subjectCoverStyle(subject);
  if (!cover) return '';
  const visual = cover.kind === 'gradient'
    ? '<div class="subject-cover-bg" style="background:' + html(cover.css) + '"></div>'
    : '<img class="subject-cover-img" src="' + html(cover.url) + '" alt="' + html(subject.name) + ' cover">';
  return '<div class="subject-cover-banner">' + visual +
    '<div class="subject-cover-actions">' +
      '<button type="button" class="button compact-btn subject-cover-btn" data-action="edit-cover" data-id="' + html(subject.id) + '">' +
        icon('image') + '<span>' + html(t('subject.changeCover')) + '</span></button>' +
    '</div>' +
  '</div>';
}

export function dashboardCardCover(subject) {
  const cover = subjectCoverStyle(subject);
  if (!cover) return '';
  if (cover.kind === 'gradient') {
    return '<div class="card-cover-strip" style="background:' + html(cover.css) + '" aria-hidden="true"></div>';
  }
  return '<div class="card-cover-strip" aria-hidden="true"><img src="' + html(cover.url) + '" alt=""></div>';
}

export function subjectXpHeaderBar(xp, tone = 'sage') {
  const breakdown = t('subject.xpBreakdown', {
    minutes: xp.focusMinutes, focusXP: xp.focusXP,
    tasks: xp.completedTasks, taskXP: xp.taskXP,
    subtasks: xp.completedSubtasks, subtaskXP: xp.subtaskXP,
  });
  const inlineText = xp.completedSubtasks
    ? t('subject.xpInlineWithSub', { minutes: xp.focusMinutes, tasks: xp.completedTasks, subtasks: xp.completedSubtasks })
    : t('subject.xpInline', { minutes: xp.focusMinutes, tasks: xp.completedTasks });
  return '<div class="subject-xp-bar tone-' + html(tone) + '" title="' + html(breakdown) + '">' +
    '<span class="xp-level-badge">' + icon('award') + '<span>' + html(t('subject.levelBadge', { level: xp.level })) + '</span></span>' +
    '<div class="xp-bar-track-wrap">' +
      '<div class="xp-bar-meta">' +
        '<strong>' + xp.totalXP.toLocaleString(getLocale()) + ' XP</strong>' +
        '<span>' + html(t('subject.xpToNext', { current: xp.xpIntoLevel, next: xp.xpForNextLevel, nextLevel: xp.level + 1 })) + '</span>' +
      '</div>' +
      '<div class="xp-progress-track" role="progressbar" aria-valuenow="' + xp.progressPercent +
        '" aria-valuemin="0" aria-valuemax="100" aria-label="' + html(t('subject.xpProgressAria', { level: xp.level, percent: xp.progressPercent })) + '">' +
        '<span style="width:' + xp.progressPercent + '%"></span>' +
      '</div>' +
    '</div>' +
    '<span class="xp-breakdown-inline">' + html(inlineText) + '</span>' +
  '</div>';
}

export function appearanceControlsMarkup(settings = {}, { compact = false } = {}) {
  const { preset, font } = resolveAppearance(settings);
  const paletteCards = themePresets.map(id => {
    const info = themePresetMeta[id];
    const selected = preset === id;
    const swatches = info.swatches.map(hex => '<i style="background:' + hex + '"></i>').join('');
    const label = t('appearance.preset.' + id + '.label');
    const desc = t('appearance.preset.' + id + '.desc');
    return '<button type="button" class="theme-preset-card' + (selected ? ' is-selected' : '') +
      '" data-action="set-theme-preset" data-id="' + id + '" aria-pressed="' + selected + '">' +
      '<span class="theme-preset-swatches" aria-hidden="true">' + swatches + '</span>' +
      '<span class="theme-preset-copy"><strong>' + html(label) + '</strong>' +
        (compact ? '' : '<small>' + html(desc) + '</small>') +
      '</span>' +
      (selected ? '<span class="theme-preset-check">' + icon('check') + '</span>' : '') +
    '</button>';
  }).join('');

  const fontButtons = fontFamilies.map(id => {
    const info = fontFamilyMeta[id];
    const selected = font === id;
    const label = t('appearance.font.' + id + '.label');
    const hint = t('appearance.font.' + id + '.hint');
    return '<button type="button" class="font-choice-btn font-preview-' + id + (selected ? ' is-selected' : '') +
      '" data-action="set-font-family" data-id="' + id + '" aria-pressed="' + selected + '" title="' + html(hint) + '">' +
      '<span class="font-choice-sample">' + info.sample + '</span>' +
      '<span class="font-choice-label">' + html(label) + '</span>' +
    '</button>';
  }).join('');

  return '<div class="appearance-section">' +
      '<div class="appearance-section-label">' + icon('palette') + '<span>' + html(t('appearance.themePalette')) + '</span></div>' +
      '<div class="theme-preset-grid' + (compact ? ' is-compact' : '') + '" role="group" aria-label="' + html(t('appearance.themePalette')) + '">' + paletteCards + '</div>' +
    '</div>' +
    '<div class="appearance-section">' +
      '<div class="appearance-section-label">' + icon('type') + '<span>' + html(t('appearance.typography')) + '</span></div>' +
      '<div class="font-choice-grid" role="group" aria-label="' + html(t('appearance.typography')) + '">' + fontButtons + '</div>' +
    '</div>';
}

export function createAppearanceController({ getData, setSettings, onAppearanceChange }) {
  const toggleBtn = document.querySelector('#appearance-toggle');
  const popover = document.querySelector('#appearance-popover');
  let open = false;

  function renderMenu() {
    const settings = getData()?.settings ?? {};
    const { preset, font } = applyAppearance(settings);
    const meta = themePresetMeta[preset];
    const presetLabel = t('appearance.preset.' + preset + '.label');
    const fontLabel = t('appearance.font.' + font + '.label');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', String(open));
      toggleBtn.setAttribute('title', t('appearance.title') + ': ' + presetLabel + ' · ' + fontLabel);
      toggleBtn.setAttribute('aria-label', t('appearance.titleFull'));
      toggleBtn.innerHTML =
        '<span class="appearance-trigger-swatch" style="background:' + meta.swatches[2] + '" aria-hidden="true"></span>' +
        '<span>' + html(t('appearance.title')) + '</span>' +
        '<span class="appearance-trigger-pill">' + html(presetLabel) + '</span>';
    }
    if (popover) {
      popover.hidden = !open;
      if (open) {
        popover.innerHTML =
          '<div class="appearance-popover-head">' +
            '<strong>' + html(t('appearance.title')) + '</strong>' +
            '<button type="button" class="icon-button" data-action="appearance-close" aria-label="' + html(t('appearance.closeMenu')) + '">' + icon('x') + '</button>' +
          '</div>' +
          appearanceControlsMarkup(settings, { compact: true });
      }
    }
    refreshIcons();
    onAppearanceChange?.({ preset, font });
  }

  function close() {
    if (!open) return;
    open = false;
    renderMenu();
  }

  document.addEventListener('click', event => {
    if (!open) return;
    if (!popover?.contains(event.target) && !toggleBtn?.contains(event.target)) {
      close();
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && open) {
      close();
      toggleBtn?.focus();
    }
  });

  const actions = {
    'appearance-toggle': () => {
      open = !open;
      renderMenu();
    },
    'appearance-close': () => {
      close();
      toggleBtn?.focus();
    },
    'set-theme-preset': preset => {
      if (!themePresets.includes(preset)) return;
      applyAppearance({ ...getData()?.settings, themePreset: preset });
      return setSettings({ themePreset: preset });
    },
    'set-font-family': fontFamily => {
      if (!fontFamilies.includes(fontFamily)) return;
      applyAppearance({ ...getData()?.settings, fontFamily });
      return setSettings({ fontFamily });
    },
  };

  return { sync: renderMenu, close, actions };
}

export function createCoverController({ getData, mutate, notify }) {
  const dialog = document.querySelector('#cover-dialog');
  let activeSubjectId = null;

  function renderDialog() {
    if (!dialog || !activeSubjectId) return;
    const subject = getData()?.subjects?.find(item => item.id === activeSubjectId);
    if (!subject) {
      dialog.close();
      return;
    }
    const cover = subjectCoverStyle(subject);
    const preview = cover
      ? (cover.kind === 'gradient'
        ? '<div class="cover-modal-preview" style="background:' + html(cover.css) + '"></div>'
        : '<div class="cover-modal-preview"><img src="' + html(cover.url) + '" alt="Current cover"></div>')
      : '<div class="cover-modal-preview is-empty"><span>' + html(t('cover.noCover')) + '</span></div>';

    const swatches = Object.values(coverGradients).map(grad => {
      const selected = subject.coverImage === grad.id;
      return '<button type="button" class="cover-gradient-swatch' + (selected ? ' is-selected' : '') +
        '" data-cover-gradient="' + html(grad.id) + '" aria-pressed="' + selected + '" title="' + html(grad.label) + '">' +
        '<span class="cover-gradient-fill" style="background:' + html(grad.css) + '"></span>' +
        '<span class="cover-gradient-name">' + html(grad.label) + '</span>' +
      '</button>';
    }).join('');

    dialog.innerHTML = '<div class="cover-modal-shell">' +
      '<header class="dialog-header">' +
        '<div><h2 id="cover-dialog-heading">' + html(t('cover.title')) + '</h2>' +
        '<p class="study-muted">' + html(subject.name) + '</p></div>' +
        '<button type="button" class="icon-button" data-cover-close aria-label="' + html(t('cover.closePicker')) + '">' + icon('x') + '</button>' +
      '</header>' +
      '<div class="cover-modal-body">' +
        preview +
        '<div class="cover-section">' +
          '<h3>' + html(t('cover.curatedGradients')) + '</h3>' +
          '<div class="cover-gradient-grid">' + swatches + '</div>' +
        '</div>' +
        '<form id="cover-upload-form" class="cover-section cover-upload-box">' +
          '<h3>' + html(t('cover.uploadLocal')) + '</h3>' +
          '<p class="study-muted">' + html(t('cover.uploadHint')) + '</p>' +
          '<div class="cover-upload-row">' +
            '<input id="cover-file-input" type="file" name="file" accept="image/png,image/jpeg,image/webp,image/gif" required>' +
            '<button type="submit" class="button primary compact-btn">' + icon('upload') + '<span>' + html(t('cover.uploadBtn')) + '</span></button>' +
          '</div>' +
          '<p id="cover-error" class="form-error" role="alert" hidden></p>' +
        '</form>' +
      '</div>' +
      '<footer class="dialog-footer">' +
        (subject.coverImage
          ? '<button type="button" class="button danger-text dialog-delete" data-cover-remove>' + icon('trash-2') + '<span>' + html(t('cover.removeBtn')) + '</span></button>'
          : '') +
        '<button type="button" class="button" data-cover-close>' + html(t('common.done')) + '</button>' +
      '</footer>' +
    '</div>';
    refreshIcons();
  }

  function open(subjectId) {
    if (!dialog) return;
    activeSubjectId = subjectId;
    renderDialog();
    if (!dialog.open) dialog.showModal();
  }

  dialog?.addEventListener('click', async event => {
    if (event.target === dialog || event.target.closest('[data-cover-close]')) {
      dialog.close();
      activeSubjectId = null;
      return;
    }
    const gradBtn = event.target.closest('[data-cover-gradient]');
    if (gradBtn && activeSubjectId) {
      const gradientId = gradBtn.dataset.coverGradient;
      gradBtn.disabled = true;
      try {
        await mutate(() => request('/subjects/' + activeSubjectId + '/cover', {
          method: 'POST',
          body: { coverImage: gradientId },
        }), t('toast.coverUpdated'));
        renderDialog();
      } catch (error) {
        notify(error.message, true);
        gradBtn.disabled = false;
      }
      return;
    }
    const removeBtn = event.target.closest('[data-cover-remove]');
    if (removeBtn && activeSubjectId) {
      removeBtn.disabled = true;
      try {
        await mutate(() => request('/subjects/' + activeSubjectId + '/cover', {
          method: 'DELETE',
        }), t('toast.coverRemoved'));
        renderDialog();
      } catch (error) {
        notify(error.message, true);
        removeBtn.disabled = false;
      }
    }
  });

  dialog?.addEventListener('submit', async event => {
    if (event.target.id !== 'cover-upload-form' || !activeSubjectId) return;
    event.preventDefault();
    const form = event.target;
    const errorEl = form.querySelector('#cover-error');
    if (errorEl) errorEl.hidden = true;
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const body = new FormData(form);
      await mutate(() => request('/subjects/' + activeSubjectId + '/cover', {
        method: 'POST',
        body,
      }), t('toast.coverUploaded'));
      renderDialog();
    } catch (error) {
      notify(error.message, true);
      if (errorEl) {
        errorEl.textContent = error.message;
        errorEl.hidden = false;
      }
    } finally {
      btn.disabled = false;
    }
  });

  return {
    open,
    actions: {
      'edit-cover': id => open(id),
    },
  };
}
