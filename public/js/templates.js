import { request } from './api.js';
import { openEditor } from './forms.js';
import { colorLabel, priorityLabel, subjectIconLabel, t } from './i18n.js';
import { durationLabel } from './study.js';
import {
  colors, dateKey, empty, html, icon, option, priorities, refreshIcons,
  subjectIcons, subjectMark, subjectUrl,
} from './ui.js';

function templateIconMarkup(iconName, color = 'sage') {
  return subjectMark({ icon: iconName || 'book-open', color }, 'small-mark');
}

export function subjectFromTemplateForm(template) {
  const palette = Object.keys(colors).map(color => {
    const label = colorLabel(color);
    return '<label class="color-choice"><input type="radio" name="color" value="' + color + '"' +
      (color === 'sage' ? ' checked' : '') + ' aria-label="' + html(label) +
      '"><span class="color-swatch tone-' + color + '" title="' + html(label) + '"></span></label>';
  }).join('');

  const taskPreview = template.defaultTasks.length
    ? '<div class="template-preview-box full-field">' +
        '<div class="template-preview-head"><strong>' + icon('list-checks') + '<span>' + html(t('templates.tasksIncluded', { count: template.defaultTasks.length })) + '</span></strong></div>' +
        '<ul class="template-preview-tasks">' +
          template.defaultTasks.map(task =>
            '<li><span>' + html(task.title) + '</span>' +
            '<small>' + html(priorityLabel(task.priority)) +
              (task.estimatedMinutes ? ' · ' + html(durationLabel(task.estimatedMinutes)) : '') +
              ' · +' + task.offsetDaysFromStart + 'd' +
            '</small></li>').join('') +
        '</ul>' +
      '</div>'
    : '';

  return '<input type="hidden" name="templateId" value="' + html(template.id) + '">' +
    '<div class="template-banner full-field">' +
      templateIconMarkup(template.icon, 'sage') +
      '<div><strong>' + html(template.name) + '</strong>' +
      '<small class="study-muted">' + html(t('templates.notesIncluded')) + '</small></div>' +
    '</div>' +
    '<div class="field"><label for="editor-tpl-subject-name">' + html(t('templates.subjectName')) + '</label>' +
      '<input id="editor-tpl-subject-name" name="name" maxlength="100" required autofocus placeholder="' + html(t('form.namePlaceholder')) + '"></div>' +
    '<div class="field"><label for="editor-tpl-start-date">' + html(t('templates.startDate')) + '</label>' +
      '<input id="editor-tpl-start-date" name="startDate" type="date" value="' + html(dateKey()) + '" required></div>' +
    '<div class="field"><label for="editor-tpl-icon">' + html(t('form.iconOrEmoji')) + '</label>' +
      '<input id="editor-tpl-icon" name="icon" value="' + html(template.icon || 'book-open') + '" list="subject-icons" maxlength="32"></div>' +
    '<datalist id="subject-icons">' + Object.keys(subjectIcons).map(code => option(code, subjectIconLabel(code))).join('') + '</datalist>' +
    '<fieldset class="color-field"><legend>' + html(t('form.colorTag')) + '</legend><div class="color-options">' + palette + '</div></fieldset>' +
    '<div class="field full-field"><label for="editor-tpl-desc">' + html(t('form.description')) + '</label>' +
      '<input id="editor-tpl-desc" name="description" maxlength="400" placeholder="' + html(t('form.descriptionPlaceholder')) + '"></div>' +
    taskPreview +
    '<div class="field full-field"><label for="editor-tpl-notes">' + html(t('form.notes')) + ' (Markdown)</label>' +
      '<textarea id="editor-tpl-notes" name="notes" rows="4" maxlength="100000">' + html(template.defaultNotes || '') + '</textarea></div>';
}

function templateTaskRowMarkup(task = { title: '', priority: 'Medium', estimatedMinutes: 60, offsetDaysFromStart: 7 }) {
  return '<div class="template-task-row" data-template-task-row>' +
    '<input type="text" data-tpl-task-title value="' + html(task.title ?? '') +
      '" maxlength="160" required placeholder="' + html(t('form.taskTitlePlaceholder')) + '" aria-label="' + html(t('form.taskTitle')) + '">' +
    '<select data-tpl-task-priority aria-label="' + html(t('form.priority')) + '">' +
      priorities.map(p => option(p, priorityLabel(p), task.priority || 'Medium')).join('') +
    '</select>' +
    '<label class="template-inline-num" title="' + html(t('form.estimatedMinutes')) + '">' +
      '<input type="number" data-tpl-task-minutes min="0" max="100000" step="5" value="' +
        html(task.estimatedMinutes ?? '') + '" placeholder="60" aria-label="' + html(t('form.estimatedMinutes')) + '">' +
      '<span>' + html(t('settings.capacityUnit')) + '</span>' +
    '</label>' +
    '<label class="template-inline-num template-offset-num" title="+N">' +
      '<span>+</span>' +
      '<input type="number" data-tpl-task-offset min="0" max="3650" step="1" value="' +
        html(task.offsetDaysFromStart ?? 0) + '" required aria-label="+N">' +
      '<span>d</span>' +
    '</label>' +
    '<button type="button" class="icon-button" data-tpl-remove-row title="' + html(t('common.remove')) + '" aria-label="' + html(t('common.remove')) + '">' +
      icon('trash-2') + '</button>' +
  '</div>';
}

export function createTemplatesController({ getData, mutate, notify, openBlankSubject }) {
  const dialog = document.querySelector('#templates-dialog');
  let menuEl = null;
  let menuTrigger = null;
  let editingTemplate = null; // null = list view, object = create/edit form

  function closeDropdown() {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
    if (menuTrigger) {
      menuTrigger.setAttribute('aria-expanded', 'false');
      menuTrigger = null;
    }
  }

  function openNewSubjectDropdown(trigger) {
    if (menuEl && menuTrigger === trigger) {
      closeDropdown();
      return;
    }
    closeDropdown();
    const data = getData();
    const templates = data?.templates ?? [];

    menuTrigger = trigger;
    trigger?.setAttribute('aria-expanded', 'true');

    menuEl = document.createElement('div');
    menuEl.id = 'new-subject-dropdown';
    menuEl.className = 'subject-template-dropdown';
    menuEl.setAttribute('role', 'menu');
    menuEl.setAttribute('aria-label', 'Create new subject');

    const templateItems = templates.length
      ? templates.map(tpl =>
          '<button type="button" class="dropdown-item" role="menuitem" data-dropdown-template="' + html(tpl.id) + '">' +
            templateIconMarkup(tpl.icon, 'lavender') +
            '<span class="dropdown-item-copy"><strong>' + html(tpl.name) + '</strong>' +
            '<small>' + html(t('templates.tasksIncluded', { count: tpl.defaultTasks.length })) +
              (tpl.defaultNotes ? ' · ' + html(t('templates.notesIncluded')) : '') + '</small></span>' +
          '</button>').join('')
      : '<p class="dropdown-empty">' + html(t('templates.noTemplates')) + '</p>';

    menuEl.innerHTML =
      '<button type="button" class="dropdown-item" role="menuitem" data-dropdown-blank>' +
        '<span class="subject-mark small-mark tone-sage" aria-hidden="true">' + icon('plus') + '</span>' +
        '<span class="dropdown-item-copy"><strong>' + html(t('templates.blankSubject')) + '</strong><small>' + html(t('templates.blankSubjectDesc')) + '</small></span>' +
      '</button>' +
      '<div class="dropdown-divider" role="separator"><span>' + html(t('templates.fromTemplate')) + '</span></div>' +
      '<div class="dropdown-templates-list">' + templateItems + '</div>' +
      '<div class="dropdown-footer">' +
        '<button type="button" class="dropdown-manage-btn" role="menuitem" data-dropdown-manage>' +
          icon('layout-template') + '<span>' + html(t('templates.manageTemplates')) + '</span>' +
        '</button>' +
      '</div>';

    document.body.append(menuEl);
    refreshIcons();

    if (trigger) {
      const rect = trigger.getBoundingClientRect();
      const menuRect = menuEl.getBoundingClientRect();
      let top = rect.bottom + 6;
      let left = rect.right - menuRect.width;
      if (left < 12) left = Math.max(12, rect.left);
      if (left + menuRect.width > window.innerWidth - 12) {
        left = Math.max(12, window.innerWidth - menuRect.width - 12);
      }
      if (top + menuRect.height > window.innerHeight - 12) {
        top = Math.max(12, rect.top - menuRect.height - 6);
      }
      menuEl.style.top = top + 'px';
      menuEl.style.left = left + 'px';
    }

    menuEl.querySelector('button')?.focus();
  }

  function openCreateFromTemplate(templateId) {
    closeDropdown();
    const data = getData();
    const template = data?.templates?.find(item => item.id === templateId);
    if (!template) return;
    if (dialog?.open) dialog.close();
    openEditor({
      title: t('templates.createFromTitle', { name: template.name }),
      content: subjectFromTemplateForm(template),
      submit: t('templates.createSubject'),
      onSubmit: form => {
        const payload = Object.fromEntries(form);
        return mutate(() => request('/subjects/from-template', {
          method: 'POST',
          body: payload,
        }), undefined, created => {
          location.hash = subjectUrl(created.subject.id);
          notify(t('templates.createdFromTemplate', { name: created.subject.name }));
        });
      },
    });
  }

  function renderTemplatesDialog() {
    if (!dialog) return;
    const data = getData();
    const templates = data?.templates ?? [];
    const subjects = data?.subjects ?? [];

    if (editingTemplate) {
      const isEdit = Boolean(editingTemplate.id);
      const taskRows = (editingTemplate.defaultTasks?.length ? editingTemplate.defaultTasks : [
        { title: '', priority: 'Medium', estimatedMinutes: 60, offsetDaysFromStart: 7 },
      ]).map(templateTaskRowMarkup).join('');

      dialog.innerHTML = '<form id="template-editor-form" class="editor-form templates-modal-form">' +
        '<header class="dialog-header">' +
          '<h2 id="templates-dialog-heading">' + html(isEdit ? t('common.edit') : t('templates.dialogTitle')) + '</h2>' +
          '<button type="button" class="icon-button" data-tpl-close aria-label="' + html(t('common.close')) + '">' + icon('x') + '</button>' +
        '</header>' +
        '<div class="dialog-body templates-editor-body">' +
          '<div class="field"><label for="tpl-name-input">' + html(t('templates.templateName')) + '</label>' +
            '<input id="tpl-name-input" name="name" value="' + html(editingTemplate.name ?? '') +
            '" maxlength="100" required autofocus placeholder="' + html(t('form.namePlaceholder')) + '"></div>' +
          '<div class="field"><label for="tpl-icon-input">' + html(t('form.iconOrEmoji')) + '</label>' +
            '<input id="tpl-icon-input" name="icon" value="' + html(editingTemplate.icon ?? 'book-open') +
            '" list="tpl-subject-icons" maxlength="32"></div>' +
          '<datalist id="tpl-subject-icons">' + Object.keys(subjectIcons).map(code => option(code, subjectIconLabel(code))).join('') + '</datalist>' +
          '<div class="field full-field"><label for="tpl-notes-input">' + html(t('form.notes')) + ' (Markdown)</label>' +
            '<textarea id="tpl-notes-input" name="defaultNotes" rows="5" maxlength="100000" placeholder="' + html(t('form.notesPlaceholder')) + '">' +
            html(editingTemplate.defaultNotes ?? '') + '</textarea></div>' +
          '<div class="field full-field">' +
            '<div class="template-tasks-header">' +
              '<label>' + html(t('subject.tabTasks')) + '</label>' +
              '<button type="button" class="button compact-btn" data-tpl-add-row>' + icon('plus') + '<span>' + html(t('common.addTask')) + '</span></button>' +
            '</div>' +
            '<div id="template-task-rows" class="template-task-rows">' + taskRows + '</div>' +
          '</div>' +
          '<p id="template-form-error" class="form-error full-field" role="alert" hidden></p>' +
        '</div>' +
        '<footer class="dialog-footer">' +
          '<button type="button" class="button" data-tpl-back>' + html(t('common.cancel')) + '</button>' +
          '<button type="submit" class="button primary">' + html(t('templates.saveTemplate')) + '</button>' +
        '</footer>' +
      '</form>';
      refreshIcons();
      return;
    }

    const saveFromSubjectBar = subjects.length
      ? '<form id="save-from-subject-form" class="templates-from-subject-bar">' +
          '<div class="templates-from-subject-copy">' +
            icon('copy') +
            '<span>' + html(t('subject.saveTemplateTitle')) + '</span>' +
          '</div>' +
          '<div class="templates-from-subject-controls">' +
            '<select name="subjectId" aria-label="' + html(t('form.chooseSubject')) + '">' +
              subjects.map(sub => option(sub.id, sub.name)).join('') +
            '</select>' +
            '<button type="submit" class="button compact-btn">' + icon('plus') + '<span>' + html(t('subject.saveTemplate')) + '</span></button>' +
          '</div>' +
        '</form>'
      : '';

    const cards = templates.length
      ? '<div class="templates-list">' + templates.map(tpl => {
          const previewTasks = tpl.defaultTasks.slice(0, 4).map(item =>
            '<span class="template-task-chip">' + html(item.title) + ' <small>+' + item.offsetDaysFromStart + 'd</small></span>').join('');
          const extra = tpl.defaultTasks.length > 4 ? '<span class="template-task-chip">+' + (tpl.defaultTasks.length - 4) + '</span>' : '';
          return '<article class="template-card">' +
            '<div class="template-card-head">' +
              '<div class="template-card-title">' +
                templateIconMarkup(tpl.icon, 'sage') +
                '<div><h3>' + html(tpl.name) + '</h3>' +
                '<p class="study-muted">' + html(t('templates.tasksIncluded', { count: tpl.defaultTasks.length })) +
                  (tpl.defaultNotes ? ' · ' + html(t('templates.notesIncluded')) : '') + '</p></div>' +
              '</div>' +
              '<div class="template-card-actions">' +
                '<button type="button" class="button primary compact-btn" data-tpl-use="' + html(tpl.id) + '">' +
                  icon('plus') + '<span>' + html(t('templates.useTemplate')) + '</span></button>' +
                '<button type="button" class="icon-button" data-tpl-edit="' + html(tpl.id) +
                  '" title="' + html(t('common.edit')) + '" aria-label="' + html(t('common.edit')) + '">' + icon('pencil') + '</button>' +
                '<button type="button" class="icon-button" data-tpl-delete="' + html(tpl.id) +
                  '" title="' + html(t('templates.deleteTemplate')) + '" aria-label="' + html(t('templates.deleteTemplate')) + '">' + icon('trash-2') + '</button>' +
              '</div>' +
            '</div>' +
            (tpl.defaultTasks.length ? '<div class="template-chip-row">' + previewTasks + extra + '</div>' : '') +
          '</article>';
        }).join('') + '</div>'
      : empty('layout-template', t('templates.noTemplates'), t('subject.saveTemplateTitle'));

    dialog.innerHTML = '<div class="templates-modal-shell">' +
      '<header class="dialog-header">' +
        '<div><h2 id="templates-dialog-heading">' + html(t('templates.dialogTitle')) + '</h2>' +
        '<p class="study-muted">' + html(t('subject.saveTemplateTitle')) + '</p></div>' +
        '<div class="templates-header-tools">' +
          '<button type="button" class="button primary compact-btn" data-tpl-new>' + icon('plus') + '<span>' + html(t('common.add')) + '</span></button>' +
          '<button type="button" class="icon-button" data-tpl-close aria-label="' + html(t('common.close')) + '">' + icon('x') + '</button>' +
        '</div>' +
      '</header>' +
      '<div class="templates-modal-body">' +
        saveFromSubjectBar +
        cards +
      '</div>' +
    '</div>';
    refreshIcons();
  }

  function openTemplatesManager(initialEdit = null) {
    closeDropdown();
    if (!dialog) return;
    editingTemplate = initialEdit;
    renderTemplatesDialog();
    if (!dialog.open) dialog.showModal();
  }

  document.addEventListener('click', async event => {
    if (menuEl && !menuEl.contains(event.target) && !menuTrigger?.contains(event.target)) {
      closeDropdown();
    }
    const blankBtn = event.target.closest('[data-dropdown-blank]');
    if (blankBtn) {
      closeDropdown();
      openBlankSubject();
      return;
    }
    const tplBtn = event.target.closest('[data-dropdown-template]');
    if (tplBtn) {
      openCreateFromTemplate(tplBtn.dataset.dropdownTemplate);
      return;
    }
    const manageBtn = event.target.closest('[data-dropdown-manage]');
    if (manageBtn) {
      openTemplatesManager();
      return;
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menuEl) {
      event.stopPropagation();
      const trigger = menuTrigger;
      closeDropdown();
      trigger?.focus();
    }
  });

  window.addEventListener('resize', closeDropdown);
  window.addEventListener('hashchange', closeDropdown);

  dialog?.addEventListener('click', async event => {
    if (event.target === dialog || event.target.closest('[data-tpl-close]')) {
      editingTemplate = null;
      dialog.close();
      return;
    }
    if (event.target.closest('[data-tpl-new]')) {
      editingTemplate = {
        name: '',
        icon: 'book-open',
        defaultNotes: '',
        defaultTasks: [{ title: '', priority: 'Medium', estimatedMinutes: 60, offsetDaysFromStart: 7 }],
      };
      renderTemplatesDialog();
      dialog.querySelector('#tpl-name-input')?.focus();
      return;
    }
    if (event.target.closest('[data-tpl-back]')) {
      editingTemplate = null;
      renderTemplatesDialog();
      return;
    }
    const addRowBtn = event.target.closest('[data-tpl-add-row]');
    if (addRowBtn) {
      const container = dialog.querySelector('#template-task-rows');
      if (container) {
        container.insertAdjacentHTML('beforeend', templateTaskRowMarkup({
          title: '',
          priority: 'Medium',
          estimatedMinutes: 60,
          offsetDaysFromStart: (container.querySelectorAll('[data-template-task-row]').length + 1) * 3,
        }));
        refreshIcons();
        container.lastElementChild?.querySelector('[data-tpl-task-title]')?.focus();
      }
      return;
    }
    const removeRowBtn = event.target.closest('[data-tpl-remove-row]');
    if (removeRowBtn) {
      removeRowBtn.closest('[data-template-task-row]')?.remove();
      return;
    }
    const useBtn = event.target.closest('[data-tpl-use]');
    if (useBtn) {
      openCreateFromTemplate(useBtn.dataset.tplUse);
      return;
    }
    const editBtn = event.target.closest('[data-tpl-edit]');
    if (editBtn) {
      const tpl = getData()?.templates?.find(item => item.id === editBtn.dataset.tplEdit);
      if (tpl) {
        editingTemplate = structuredClone(tpl);
        renderTemplatesDialog();
      }
      return;
    }
    const delBtn = event.target.closest('[data-tpl-delete]');
    if (delBtn) {
      const id = delBtn.dataset.tplDelete;
      const tpl = getData()?.templates?.find(item => item.id === id);
      if (!tpl) return;
      delBtn.disabled = true;
      try {
        await mutate(() => request('/templates/' + id, { method: 'DELETE' }), t('templates.deletedTemplate', { name: tpl.name }));
        renderTemplatesDialog();
      } catch (error) {
        delBtn.disabled = false;
        notify(error.message, true);
      }
    }
  });

  dialog?.addEventListener('submit', async event => {
    if (event.target.id === 'save-from-subject-form') {
      event.preventDefault();
      const subjectId = event.target.elements.subjectId.value;
      if (!subjectId) return;
      const btn = event.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await mutate(() => request('/templates/from-subject/' + subjectId, { method: 'POST', body: {} }),
          t('templates.savedTemplate', { name: subjects.find(s => s.id === subjectId)?.name || '' }));
        renderTemplatesDialog();
      } catch (error) {
        notify(error.message, true);
      } finally {
        btn.disabled = false;
      }
      return;
    }
    if (event.target.id === 'template-editor-form') {
      event.preventDefault();
      const form = event.target;
      const errorEl = form.querySelector('#template-form-error');
      errorEl.hidden = true;
      const name = form.elements.name.value.trim();
      const iconValue = form.elements.icon.value.trim() || 'book-open';
      const defaultNotes = form.elements.defaultNotes.value;
      const rows = [...form.querySelectorAll('[data-template-task-row]')];
      const defaultTasks = rows
        .map(row => {
          const title = row.querySelector('[data-tpl-task-title]').value.trim();
          const priority = row.querySelector('[data-tpl-task-priority]').value;
          const minsRaw = row.querySelector('[data-tpl-task-minutes]').value.trim();
          const offsetRaw = row.querySelector('[data-tpl-task-offset]').value.trim();
          return {
            title,
            priority,
            estimatedMinutes: minsRaw === '' ? null : Number(minsRaw),
            offsetDaysFromStart: offsetRaw === '' ? 0 : Number(offsetRaw),
          };
        })
        .filter(item => item.title);

      const isEdit = Boolean(editingTemplate?.id);
      const id = editingTemplate?.id;
      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await mutate(() => request('/templates' + (isEdit ? '/' + id : ''), {
          method: isEdit ? 'PATCH' : 'POST',
          body: { name, icon: iconValue, defaultNotes, defaultTasks },
        }), t('templates.savedTemplate', { name }));
        editingTemplate = null;
        renderTemplatesDialog();
      } catch (error) {
        errorEl.textContent = error.message;
        errorEl.hidden = false;
        notify(error.message, true);
      } finally {
        submitBtn.disabled = false;
      }
    }
  });

  const actions = {
    'new-subject-menu': (_id, button) => openNewSubjectDropdown(button),
    'open-templates': () => openTemplatesManager(),
    'use-template': id => openCreateFromTemplate(id),
    'save-subject-template': async (subjectId, button) => {
      if (button) button.disabled = true;
      try {
        await mutate(() => request('/templates/from-subject/' + subjectId, { method: 'POST', body: {} }),
          undefined, created => {
            notify(t('templates.savedTemplate', { name: created.name }), false, {
              label: t('templates.dialogTitle'),
              action: 'open-templates',
            });
          });
      } finally {
        if (button) button.disabled = false;
      }
    },
  };

  return { actions, openNewSubjectDropdown, openTemplatesManager, openCreateFromTemplate, closeDropdown };
}
