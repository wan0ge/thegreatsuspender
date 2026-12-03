/* global chrome */
var workbenchClient = (function() {
  'use strict';

  function t(key) {
    var values = Array.prototype.slice.call(arguments, 1);
    return chrome.i18n.getMessage(key).replace(/\{\{GS_SUB_(\d+)\}\}/g, function(match, index) {
      return values[index] == null ? '' : String(values[index]);
    });
  }

  function plural(count, singularKey, pluralKey) {
    return count + ' ' + t(count === 1 ? singularKey : pluralKey || singularKey);
  }

  function request(command, payload) {
    return new Promise(function(resolve, reject) {
      if (!window.chrome || !chrome.runtime || !chrome.runtime.sendMessage) {
        reject(new Error(t('ui_client_wrong_context')));
        return;
      }
      chrome.runtime.sendMessage({ action: 'workbench', command: command, payload: payload || {} }, function(response) {
        var error = chrome.runtime.lastError;
        if (error) return reject(new Error(error.message));
        if (!response || response.ok !== true) {
          return reject(new Error(response && response.error ? response.error : t('ui_client_no_response')));
        }
        resolve(response.data);
      });
    });
  }

  function api(object, method, args) {
    return new Promise(function(resolve, reject) {
      if (!object || typeof object[method] !== 'function') return reject(new Error(t('ui_client_unsupported_api') + method + t('ui_common_sentence_end')));
      try {
        object[method].apply(object, (args || []).concat(function(value) {
          var error = chrome.runtime.lastError;
          if (error) reject(new Error(error.message));
          else resolve(value);
        }));
      } catch (error) { reject(error); }
    });
  }

  function node(tag, attributes, children) {
    var element = document.createElement(tag);
    Object.keys(attributes || {}).forEach(function(key) {
      var value = attributes[key];
      if (key === 'text') element.textContent = value == null ? '' : String(value);
      else if (key === 'class') element.className = value;
      else if (key === 'on') Object.keys(value).forEach(function(event) { element.addEventListener(event, value[event]); });
      else if (key === 'checked' || key === 'disabled' || key === 'hidden' || key === 'value') element[key] = value;
      else if (value !== null && value !== undefined) element.setAttribute(key, String(value));
    });
    (children || []).forEach(function(child) { if (child) element.appendChild(typeof child === 'string' ? document.createTextNode(child) : child); });
    return element;
  }

  function button(text, handler, attributes) {
    return node('button', Object.assign({ type: 'button', text: text, on: { click: handler } }, attributes || {}));
  }

  function select(options, value, attributes) {
    var element = node('select', attributes || {});
    options.forEach(function(option) { element.appendChild(node('option', { value: option[0], text: option[1] })); });
    if (value !== undefined && value !== null) element.value = String(value);
    return element;
  }

  function field(text, input, help) {
    var label = node('label', { class: 'field' }, [node('span', { text: text }), input]);
    if (help) label.appendChild(node('small', { text: help }));
    return label;
  }

  function check(text, input, help) {
    var label = node('label', { class: 'check-field' }, [input, node('span', { text: text })]);
    if (help) label.appendChild(node('small', { text: help }));
    return label;
  }

  function notice(element, text, kind) {
    element.textContent = text || '';
    element.classList.toggle('is-error', kind === 'error');
    element.classList.toggle('is-success', kind === 'success');
    element.hidden = !text;
  }

  function date(value) {
    return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : t('ui_common_not_recorded');
  }

  function duration(ms) {
    if (!Number.isFinite(Number(ms))) return t('ui_common_not_recorded');
    var minutes = Math.floor(Math.max(0, Number(ms)) / 60000);
    if (minutes < 1) return t('ui_common_less_than_a_minute');
    if (minutes < 60) return minutes + t('ui_common_min');
    var hours = Math.floor(minutes / 60);
    return hours + t('ui_common_h') + (minutes % 60 ? ' ' + minutes % 60 + t('ui_common_min') : '');
  }

  function expiry(value) {
    if (!value) return '';
    if (value.session) return t('ui_common_until_browser_restart');
    if (value.until) return t('ui_common_until_prefix') + date(value.until);
    return t('ui_common_until_ended');
  }

  // The chosen theme is remembered so the next page opens in it without a flash.
  function theme(value) {
    document.documentElement.dataset.theme = value || 'system';
    try { localStorage.setItem('gsUiTheme', value || 'system'); } catch (error) { /* Optional. */ }
  }
  try { document.documentElement.dataset.theme = localStorage.getItem('gsUiTheme') || 'system'; } catch (error) { /* Optional. */ }

  function subscribe(listener) {
    var timer;
    function receive(message) {
      if (message && message.action === 'workbenchChanged') {
        clearTimeout(timer);
        timer = setTimeout(listener, 100);
      }
    }
    if (window.chrome && chrome.runtime) chrome.runtime.onMessage.addListener(receive);
    return function() {
      clearTimeout(timer);
      if (window.chrome && chrome.runtime) chrome.runtime.onMessage.removeListener(receive);
    };
  }

  function collectResults(result) {
    var skipped = [], errors = [], warnings = [], changed = [], seen = new Set();
    function visit(value, depth) {
      if (!value || typeof value !== 'object' || depth > 5 || seen.has(value)) return;
      seen.add(value);
      if (Array.isArray(value.skipped)) value.skipped.forEach(function(row) { skipped.push(row); });
      if (Array.isArray(value.errors)) value.errors.forEach(function(error) { errors.push(error); });
      if (Array.isArray(value.warnings)) value.warnings.forEach(function(warning) { warnings.push(warning); });
      if (Array.isArray(value.changed)) value.changed.forEach(function(id) { changed.push(id); });
      Object.keys(value).forEach(function(key) { if (!['skipped', 'errors', 'warnings', 'changed', 'tabs', 'eligible', 'entries'].includes(key)) visit(value[key], depth + 1); });
    }
    visit(result, 0);
    var uniqueSkipped = new Map();
    skipped.forEach(function(row) {
      var saved = row.entry && (row.entry.before || row.entry.after || row.entry.restored);
      var key = [row.id || row.tabId || row.uid || row.entry && row.entry.key || '', row.originalUrl || row.url || saved && (saved.originalUrl || saved.url) || '', (row.reasons || [row.reason || '']).join(',')].join('|');
      if (!uniqueSkipped.has(key)) uniqueSkipped.set(key, row);
    });
    return { skipped: Array.from(uniqueSkipped.values()), errors: errors, warnings: Array.from(new Set(warnings)), changed: Array.from(new Set(changed)) };
  }

  function resultText(result, fallback) {
    if (result && typeof result.summary === 'string') return result.summary;
    var detail = collectResults(result);
    var parts = [];
    if (detail.changed.length) parts.push(t('ui_client_changed_count', detail.changed.length, detail.changed.length === 1 ? '' : 's'));
    if (result && Array.isArray(result.restored)) parts.push(t('ui_client_restored_count', result.restored.length));
    if (detail.skipped.length) parts.push(t('ui_client_skipped_count', detail.skipped.length));
    if (detail.errors.length) parts.push(detail.errors.length + ' ' + t('ui_common_errors'));
    if (result && Array.isArray(result.scopes)) {
      if (!result.scopes.length) parts.push(t('ui_client_no_limit_pressure'));
      result.scopes.forEach(function(scope) {
        parts.push((scope.workspaceId ? t('ui_client_workspace_limit') : t('ui_client_tab_limit')) + t('ui_common_colon') + scope.before + ' → ' + scope.after + t('ui_client_awake_suffix') + (scope.reachedTarget ? '' : t('ui_client_target_not_reached')));
      });
    }
    return parts.length ? parts.join(t('ui_common_list_separator')) + t('ui_common_sentence_end') : fallback || t('ui_common_saved_dot');
  }

  function renderResult(element, result, fallback) {
    element.replaceChildren(node('p', { text: resultText(result, fallback) }));
    var detail = collectResults(result);
    if (detail.skipped.length) {
      var list = node('ul', { class: 'reason-list' });
      detail.skipped.forEach(function(row) {
        var saved = row.entry && (row.entry.before || row.entry.after || row.entry.restored);
        list.appendChild(node('li', {}, [node('strong', { text: row.title || row.originalUrl || row.url || saved && (saved.title || saved.originalUrl || saved.url) || t('ui_client_tab_unnamed') + (row.id || row.tabId || '') }), node('span', { text: (row.reasons || [row.reason || t('ui_common_unavailable')]).join(', ') })]));
      });
      element.appendChild(list);
    }
    detail.errors.forEach(function(error) { element.appendChild(node('p', { class: 'error-text', text: typeof error === 'string' ? error : error.error || error.message || t('ui_client_operation_failed') })); });
    detail.warnings.forEach(function(warning) { element.appendChild(node('p', { class: 'warning-text', text: typeof warning === 'string' ? warning : warning.message || t('ui_client_operation_warning') })); });
    if (result && Number.isFinite(result.remaining) && result.remaining > 0) element.appendChild(node('p', { class: 'warning-text', text: result.remaining + t('ui_client_remaining_entries') }));
    element.hidden = false;
  }

  function confirm(options) {
    var trigger = document.activeElement;
    var triggerKey = trigger && trigger.dataset.focusKey;
    return new Promise(function(resolve) {
      var dialog = node('dialog', { class: 'confirm-dialog', 'aria-labelledby': 'confirmation-title' });
      var title = node('h2', { id: 'confirmation-title', text: options.title });
      var cancel = button(t('ui_common_cancel'), function() { finish(false); });
      var accept = button(options.accept || t('ui_common_confirm'), function() { finish(true); }, { class: options.destructive ? 'danger solid' : 'primary' });
      var form = node('form', { method: 'dialog' });
      form.addEventListener('submit', function(event) { event.preventDefault(); finish(true); });
      form.append(title);
      if (options.text) form.append(node('p', { text: options.text }));
      if (options.detail) form.append(options.detail);
      form.append(node('div', { class: 'button-row' }, [cancel, accept]));
      dialog.append(form);
      function finish(value) {
        dialog.close();
        dialog.remove();
        var focusTarget = trigger && trigger.isConnected ? trigger : triggerKey ? Array.from(document.querySelectorAll('[data-focus-key]')).find(function(element) { return element.dataset.focusKey === triggerKey; }) : null;
        if (focusTarget) focusTarget.focus();
        resolve(value);
      }
      dialog.addEventListener('cancel', function(event) { event.preventDefault(); finish(false); });
      document.body.appendChild(dialog);
      dialog.showModal();
      (options.focus || cancel).focus();
    });
  }

  // Plain-language versions of the engine's reasons a tab was left as it was.
  var REASONS = {
    'Unsaved form or editable content': t('ui_reason_unsaved'),
    'Always keep awake': t('ui_reason_always_awake'),
    'Snoozed': t('ui_reason_snoozed'),
    'Temporarily excluded': t('ui_reason_temporary'),
    'Page is still loading': t('ui_reason_loading'),
    'Playing audio': t('ui_common_playing_audio'),
    'Pinned tab': t('ui_common_pinned'),
    'Active tab': t('ui_reason_active'),
    'Browser is offline': t('ui_reason_offline'),
    'Computer is charging': t('ui_reason_charging'),
    'Browser, private, or extension page': t('ui_reason_browser_pages'),
    'tab-unavailable-or-excluded': t('ui_reason_tab_unavailable'),
    'Tab is still loading': t('ui_reason_tab_still_loading'),
    'Browser or extension page': t('ui_reason_browser_or_extension_page'),
    'Local file access is disabled': t('ui_reason_local_file_disabled'),
    'Automatic suspension is disabled': t('ui_reason_auto_suspend_disabled'),
    'Form input protection': t('ui_reason_form_input'),
    'Never-suspend list': t('ui_reason_never_list'),
    'Charging protection': t('ui_reason_charging_protection'),
    'Offline protection': t('ui_reason_offline_protection'),
    'Tab state could not be verified': t('ui_reason_state_unverified'),
    'Protected by legacy suspension preferences.': t('ui_reason_legacy_protected')
  };
  function reasonText(reason) { return REASONS[reason] || reason; }

  function favicon(url) {
    return chrome.runtime.getURL('_favicon/') + '?pageUrl=' + encodeURIComponent(url || '') + '&size=32';
  }

  // Uses the page's inline <svg> sprite: <symbol id="i-NAME">.
  function icon(name) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-' + name);
    svg.appendChild(use);
    return svg;
  }

  async function openPage(path) {
    await api(chrome.tabs, 'create', [{ url: chrome.runtime.getURL(path) }]);
  }

  async function focusTab(row) {
    if (!row) throw new Error(t('ui_client_select_tab_first'));
    await api(chrome.tabs, 'update', [row.id, { active: true }]);
    await api(chrome.windows, 'update', [row.windowId, { focused: true }]);
  }

  function searchKeys(event, input) {
    var editing = event.target && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName));
    if ((event.key === '/' && !editing) || (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey))) {
      event.preventDefault();
      input.focus();
      input.select();
    }
  }

  return { t: t, plural: plural, request: request, api: api, node: node, button: button, select: select, field: field, check: check, notice: notice, date: date, duration: duration, expiry: expiry, theme: theme, subscribe: subscribe, collectResults: collectResults, resultText: resultText, renderResult: renderResult, confirm: confirm, openPage: openPage, focusTab: focusTab, searchKeys: searchKeys, favicon: favicon, icon: icon, reasonText: reasonText };
})();
