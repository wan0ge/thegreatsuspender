/* global workbenchClient, legacyUi */
(function() {
  'use strict';
  legacyUi.localise(document);
  var C = workbenchClient, n = C.node;
  var FIELD_KEYS = { url: 'd_field_url', title: 'd_field_title', window: 'd_field_window', index: 'd_field_index', pinned: 'd_field_pinned', asleep: 'd_field_asleep', group: 'd_field_group', workspace: 'd_field_workspace' };
  var VIEWS = {
    tabs: [C.t('d_view_tabs'), C.t('d_view_tabs_desc')],
    duplicates: [C.t('d_view_duplicates'), C.t('d_view_duplicates_desc')],
    workspaces: [C.t('ui_common_workspaces'), C.t('d_view_workspaces_desc')],
    snapshots: [C.t('o_section_snapshots'), C.t('d_view_snapshots_desc')],
    archive: [C.t('ui_common_archive'), C.t('d_view_archive_desc')]
  };
  var COLORS = ['blue', 'green', 'orange', 'purple', 'red', 'cyan', 'pink', 'yellow', 'grey'];
  var TIMER_OPTIONS = [['0.33', C.t('ui_common_20_seconds')], ['1', C.t('ui_common_1_minute')], ['5', C.t('ui_common_5_minutes')], ['10', C.t('ui_common_10_minutes')], ['15', C.t('ui_common_15_minutes')], ['30', C.t('ui_common_30_minutes')], ['60', C.t('ui_common_hour')], ['120', C.t('ui_common_2_hours')], ['240', C.t('ui_common_4_hours')], ['360', C.t('ui_common_6_hours')], ['720', C.t('ui_common_12_hours')], ['1440', C.t('ui_common_1_day')], ['2880', C.t('ui_common_2_days')], ['4320', C.t('ui_common_3_days')], ['10080', C.t('ui_common_1_week')], ['20160', C.t('ui_common_2_weeks')], ['0', C.t('ui_common_never')]];
  var UNSAVED = 'Unsaved form or editable content';
  var IGNORED = ['already-asleep', 'already-awake'];
  var VERBS = { suspend: C.t('ui_common_suspend'), restore: C.t('ui_common_wake'), archive: C.t('ui_common_archive'), close: C.t('ui_common_close') };

  var params = new URL(location.href).searchParams;
  var route = { view: params.get('view') || 'tabs', query: params.get('q') || '', status: params.get('status') || 'all', window: params.get('window') || 'all', workspace: params.get('workspace') || '' };
  if (!VIEWS[route.view]) route.view = 'tabs';
  if (!['all', 'awake', 'asleep', 'kept'].includes(route.status)) route.status = 'all';

  var data = null, busy = false, loading = false, refreshAgain = false;
  var selected = new Set(), focusId = null, visible = [];
  var contentKey = '', tabsUi = null, rowNodes = new Map(), headingNodes = new Map();
  var editing = null, compareState = { before: '', after: '', diff: null }, duplicateChoice = new Map();
  var force = null;
  var content = $('view-content');

  function $(id) { return document.getElementById(id); }
  function tabTitle(row) { return row.title || row.originalUrl || row.url || C.t('ui_common_untitled_tab'); }
  function site(url) {
    try { var parsed = new URL(url); return parsed.protocol === 'file:' ? C.t('ui_common_local_file') : parsed.hostname.replace(/^www\./, '') || url; }
    catch (error) { return url || ''; }
  }
  function workspaceById(id) { return data && data.workspaces.find(function(item) { return item.id === id; }) || null; }
  function colorClass(color) { return 'color-' + (COLORS.includes(color) ? color : 'blue'); }
  function dot(color) { return n('span', { class: 'dot ' + colorClass(color), 'aria-hidden': 'true' }); }
  function button(label, handler, attributes, icon) {
    var element = C.button(label, handler, attributes);
    if (icon) element.prepend(C.icon(icon));
    return element;
  }
  function empty(title, text, action) {
    return n('div', { class: 'empty-state' }, [n('img', { src: 'img/suspendy-guy.png', alt: '' }), n('h2', { text: title }), n('p', { text: text }), action || null]);
  }
  function until(value) {
    if (!value) return '';
    if (value.session) return C.t('ui_common_until_browser_restart_lower');
    if (!value.until) return C.t('ui_common_until_off');
    var date = new Date(value.until), today = new Date();
    var time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return C.t('ui_common_until_lower') + (date.toDateString() === today.toDateString() ? time : date.toLocaleDateString(undefined, { weekday: 'short' }) + ' ' + time);
  }
  function when(value) { return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''; }
  function timerLabel(minutes) {
    var match = TIMER_OPTIONS.find(function(option) { return Number(option[0]) === Number(minutes); });
    return match ? match[1].toLowerCase() : minutes + C.t('ui_common_minutes');
  }
  function keptReasons(row) {
    return (row.protectionReasons || []).filter(function(reason) { return reason !== 'Active tab'; });
  }
  function isKept(row) { return !row.asleep && (!!row.snooze || keptReasons(row).length > 0); }
  function windowLabels() {
    var labels = new Map();
    data.tabs.forEach(function(row) { if (!labels.has(row.windowId)) labels.set(row.windowId, C.t('d_window_label') + (Number(row.windowOrdinal) + 1)); });
    return labels;
  }
  function saveRoute() {
    var url = new URL(location.href);
    url.search = '';
    url.searchParams.set('view', route.view);
    if (route.query) url.searchParams.set('q', route.query);
    if (route.status !== 'all') url.searchParams.set('status', route.status);
    if (route.window !== 'all') url.searchParams.set('window', route.window);
    if (route.workspace) url.searchParams.set('workspace', route.workspace);
    history.replaceState(null, '', url.href);
  }
  function navigate(view, workspace) {
    route.view = view;
    route.workspace = workspace || '';
    if (view !== 'tabs') selected.clear();
    editing = null;
    saveRoute();
    render();
    $('view-title').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  /* Result of the last action, with Undo and "do it anyway" when typing blocked it. */
  function showResult(text, options) {
    options = options || {};
    var bar = $('result');
    bar.hidden = false;
    bar.classList.toggle('is-error', !!options.error);
    $('result-text').textContent = text;
    $('result-undo').hidden = !options.undo;
    force = options.force && options.force.ids.length ? options.force : null;
    $('result-force').hidden = !force;
    if (force) $('result-force').textContent = C.t('d_anyway_action', VERBS[force.action]);
    var skipped = options.skipped || [];
    $('result-details').hidden = !skipped.length;
    $('result-details').open = false;
    $('result-summary').textContent = C.t(skipped.length === 1 ? 'ui_common_see_why' : 'ui_common_see_why_count', skipped.length);
    $('result-reasons').replaceChildren.apply($('result-reasons'), skipped.map(function(row) {
      var saved = row.entry || {};
      return n('li', {}, [n('strong', { text: row.title || saved.title || row.originalUrl || saved.originalUrl || C.t('ui_common_tab_label') }), n('span', { text: (row.reasons || [row.reason || C.t('ui_common_unavailable')]).map(C.reasonText).join(C.t('ui_common_comma')) })]);
    }));
  }
  function errorResult(error) { showResult(error && error.message || String(error), { error: true }); }
  function describe(action, result, ids, chosen) {
    var detail = C.collectResults(result);
    var skipped = detail.skipped.filter(function(row) { return !(row.reasons || [row.reason]).every(function(reason) { return IGNORED.includes(reason); }); });
    var unsaved = skipped.filter(function(row) { return (row.reasons || []).includes(UNSAVED); });
    var changed = detail.changed.length;
    var done = { suspend: C.t('ui_common_suspended'), restore: C.t('ui_common_woke'), archive: C.t('ui_common_archived'), close: C.t('ui_common_close_verb') }[action];
    var force = unsaved.length && action !== 'restore' ? { action: action, ids: unsaved.map(function(row) { return row.id; }) } : null;
    var single = ids && ids.length === 1 && (chosen || data && data.tabs.find(function(row) { return row.id === ids[0]; }));
    if (single) {
      var name = C.t('d_quote_open') + tabTitle(single) + C.t('d_quote_close');
      if (unsaved.length) return { text: name + C.t('d_unsaved_single'), skipped: [], changed: changed, force: force };
      if (skipped.length) return { text: name + C.t('d_left_as_was') + (skipped[0].reasons || [skipped[0].reason]).map(C.reasonText).join(C.t('ui_common_comma')).toLowerCase() + C.t('ui_common_sentence_end'), skipped: [], changed: changed, force: null };
      if (changed) return { text: done + ' ' + name + C.t('ui_common_sentence_end'), skipped: [], changed: changed, force: null };
    }
    var text = changed ? done + ' ' + C.plural(changed, 'ui_common_tab', 'ui_common_tabs') + C.t('ui_common_sentence_end') : C.t('ui_common_nothing_changed');
    if (skipped.length) text += ' ' + C.plural(skipped.length, 'ui_common_tab', 'ui_common_tabs') + ' ' + (action === 'restore' ? C.t('ui_common_stayed_asleep') : action === 'suspend' ? C.t('ui_common_stayed_awake') : C.t('ui_common_stayed_open')) + C.t('ui_common_sentence_end');
    if (unsaved.length) text += ' ' + C.t(unsaved.length === 1 ? 'ui_client_one_unsaved' : 'ui_client_many_unsaved', unsaved.length);
    if (detail.errors.length) text += ' ' + C.plural(detail.errors.length, 'ui_common_error', 'ui_common_errors') + C.t('ui_common_sentence_end');
    return { text: text, skipped: skipped, changed: changed, force: force };
  }

  async function operation(command, payload, trigger) {
    if (busy) return null;
    busy = true;
    if (trigger) trigger.setAttribute('aria-busy', 'true');
    updateBusy();
    try { return await C.request(command, payload); }
    catch (error) { errorResult(error); return null; }
    finally {
      busy = false;
      if (trigger) trigger.removeAttribute('aria-busy');
      await refresh();
    }
  }
  async function run(action, ids, trigger, override) {
    if (!ids.length || busy) return;
    var chosen = ids.length === 1 ? data.tabs.find(function(row) { return row.id === ids[0]; }) : null;
    var known = chosen && chosen.dirty && !chosen.asleep ? chosen : null;
    if (known && action !== 'restore' && !(override && override.ignoreDrafts)) {
      // We already know this page has typing in it: ask once, then go ahead.
      var go = await C.confirm({ title: C.t('d_confirm_tab_title', VERBS[action], tabTitle(known)), text: C.t('d_typed_confirm'), accept: C.t('d_anyway_action', VERBS[action]), destructive: true });
      if (!go) return;
      override = Object.assign({}, override, { ignoreDrafts: true, confirmed: true });
    }
    if ((action === 'archive' || action === 'close') && !(override && override.confirmed)) {
      var accepted = await C.confirm({
        title: C.t('d_confirm_count_title', VERBS[action], C.plural(ids.length, 'ui_common_tab', 'ui_common_tabs')),
        text: action === 'archive' ? C.t('d_archive_confirm') :
          C.t('d_close_confirm'),
        accept: VERBS[action] + ' ' + C.plural(ids.length, 'ui_common_tab', 'ui_common_tabs'), destructive: action === 'close'
      });
      if (!accepted) return;
    }
    // Tabs picked here are explicit choices: keep-awake rules don't apply, unsaved typing still asks.
    var options = { allowActive: true, explicit: true, reason: 'workbench', ignoreDrafts: !!(override && override.ignoreDrafts) };
    if (action === 'archive') {
      var first = chosen || data.tabs.find(function(row) { return row.id === ids[0]; });
      options.label = first ? tabTitle(first) + (ids.length > 1 ? C.t('d_archive_label_join') + C.plural(ids.length - 1, 'ui_common_more_tab', 'ui_common_more_tabs') : '') : C.plural(ids.length, 'ui_common_archived_tab_count', 'ui_common_archived_tab_count_plural');
    }
    var result = await operation('action.run', { action: action, tabIds: ids, options: options }, trigger);
    if (!result) return;
    if (action === 'archive' || action === 'close') ids.forEach(function(id) { selected.delete(id); });
    var outcome = describe(action, result, ids, chosen);
    showResult(outcome.text, { skipped: outcome.skipped, undo: outcome.changed > 0, force: outcome.force });
    render();
  }

  async function refresh() {
    if (busy || loading) { refreshAgain = true; return; }
    loading = true;
    try {
      data = await C.request('view.get');
      if (!Array.isArray(data.tabs) || !Array.isArray(data.workspaces)) throw new Error(C.t('d_incomplete_view'));
      var live = new Set(data.tabs.map(function(row) { return row.id; }));
      selected.forEach(function(id) { if (!live.has(id)) selected.delete(id); });
      if (route.workspace && !workspaceById(route.workspace)) route.workspace = '';
      C.theme(data.settings.theme);
      render();
    } catch (error) {
      errorResult(error);
      if (!data) content.replaceChildren(empty(C.t('d_load_tabs_failed'), C.t('d_reload_no_changes')));
    } finally {
      loading = false;
      content.setAttribute('aria-busy', 'false');
      if (refreshAgain) { refreshAgain = false; refresh(); }
    }
  }

  function render() {
    if (!data) return;
    renderNavigation();
    var workspace = route.view === 'tabs' && route.workspace ? workspaceById(route.workspace) : null;
    var heading = $('view-title');
    heading.tabIndex = -1;
    heading.replaceChildren();
    if (workspace) heading.append(dot(workspace.color), ' ', workspace.name);
    else heading.textContent = VIEWS[route.view][0];
    $('view-description').textContent = workspace ? workspaceSummary(workspace) : VIEWS[route.view][1];
    $('view-actions').replaceChildren();
    if (workspace) $('view-actions').append.apply($('view-actions'), workspaceButtons(workspace, true));
    var undo = $('undo-button');
    undo.disabled = !data.undoSummary || busy;
    undo.title = data.undoSummary ? C.t('ui_common_undo_your_last_action') : C.t('ui_common_nothing_to_undo');
    if (route.view === 'tabs') renderTabs();
    else if (route.view === 'duplicates') renderDuplicates();
    else if (route.view === 'workspaces') renderWorkspaces();
    else if (route.view === 'snapshots') renderSnapshots();
    else renderArchive();
  }
  function updateBusy() {
    $('undo-button').disabled = busy || !data || !data.undoSummary;
    document.querySelectorAll('[data-busy-sensitive]').forEach(function(element) { element.disabled = busy || element.dataset.blocked === 'true'; });
    document.querySelectorAll('.menu').forEach(function(menu) { menu.classList.toggle('is-disabled', busy || menu.dataset.blocked === 'true'); });
  }

  function renderNavigation() {
    var nav = $('main-navigation');
    var extra = (data.duplicates || []).reduce(function(total, group) { return total + group.tabs.length - 1; }, 0);
    var counts = { tabs: data.tabs.length, duplicates: extra || '', workspaces: data.workspaces.length || '', snapshots: (data.snapshots || []).length || '', archive: (data.archive || []).reduce(function(total, item) { return total + item.tabs.length; }, 0) || '' };
    if (!nav.children.length) {
      Object.keys(VIEWS).forEach(function(key) {
        var link = n('a', { class: 'nav-link', href: 'dashboard.html?view=' + key, 'data-view': key }, [n('span', { class: 'nav-label' }, [n('span', { text: VIEWS[key][0] })]), n('span', { class: 'nav-count' })]);
        link.addEventListener('click', function(event) { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); navigate(key); });
        nav.appendChild(link);
      });
    }
    Array.from(nav.children).forEach(function(link) {
      var key = link.dataset.view;
      if (key === route.view && !route.workspace) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
      link.lastChild.textContent = counts[key];
    });
    var rail = $('workspace-navigation');
    rail.replaceChildren();
    data.workspaces.forEach(function(workspace) {
      var open = data.tabs.filter(function(row) { return row.workspaceId === workspace.id; }).length;
      var link = n('a', { class: 'nav-link', href: 'dashboard.html?view=tabs&workspace=' + encodeURIComponent(workspace.id) }, [n('span', { class: 'nav-label' }, [dot(workspace.color), n('span', { text: workspace.name })]), n('span', { class: 'nav-count', text: workspace.hibernated ? C.t('d_filter_asleep') : open || '' })]);
      if (route.view === 'tabs' && route.workspace === workspace.id) link.setAttribute('aria-current', 'page');
      link.addEventListener('click', function(event) { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); navigate('tabs', workspace.id); });
      rail.appendChild(link);
    });
    if (!data.workspaces.length) rail.appendChild(n('p', { class: 'rail-hint', text: C.t('d_no_workspace_hint') }));
  }

  /* ---------- Tabs ---------- */
  function menu(label, icon, build, attributes) {
    var panel = n('div', { class: 'menu-panel', role: 'menu' });
    var summary = n('summary', { 'aria-haspopup': 'menu' }, [C.icon(icon), label]);
    var chev = C.icon('chevron'); chev.classList.add('chev'); summary.appendChild(chev);
    var details = n('details', Object.assign({ class: 'menu' }, attributes || {}), [summary, panel]);
    details.addEventListener('toggle', function() {
      if (!details.open) return;
      document.querySelectorAll('details.menu[open]').forEach(function(other) { if (other !== details) other.open = false; });
      panel.replaceChildren.apply(panel, build());
      var first = panel.querySelector('button'); if (first) first.focus();
    });
    return details;
  }
  function menuItem(label, handler, extra) {
    var item = C.button('', function(event) { event.currentTarget.closest('details').open = false; handler(event); }, { role: 'menuitem' });
    if (extra) item.append(extra, ' ');
    item.append(label);
    return item;
  }
  function selectedRows() { return data.tabs.filter(function(row) { return selected.has(row.id); }); }

  function buildTabsView() {
    var ui = {};
    ui.search = n('input', { type: 'search', placeholder: C.t('d_search_tabs_placeholder'), autocomplete: 'off', 'aria-label': C.t('d_search_tabs_aria') });
    ui.search.addEventListener('input', function() { route.query = ui.search.value; saveRoute(); renderTabs(); });
    var searchField = n('label', { class: 'search-field' }, [C.icon('search'), ui.search, n('kbd', { class: 'search-key', text: '/' })]);
    ui.status = n('fieldset', { class: 'segmented' }, [n('legend', { class: 'sr-only', text: C.t('ui_common_show') })]);
    [['all', C.t('d_filter_all')], ['awake', C.t('d_filter_awake')], ['asleep', C.t('d_filter_asleep')], ['kept', C.t('ui_common_kept_awake')]].forEach(function(pair) {
      var input = n('input', { type: 'radio', name: 'status', value: pair[0] });
      input.addEventListener('change', function() { route.status = pair[0]; saveRoute(); renderTabs(); });
      ui.status.appendChild(n('label', {}, [input, n('span', { text: pair[1] })]));
    });
    ui.windowSelect = n('select', { 'aria-label': C.t('ui_common_window_label') });
    ui.windowSelect.addEventListener('change', function() { route.window = ui.windowSelect.value; saveRoute(); renderTabs(); });
    ui.filters = n('div', { class: 'filters' }, [searchField, ui.status, ui.windowSelect]);

    ui.selectAll = n('input', { type: 'checkbox', 'aria-label': C.t('d_select_all_shown') });
    ui.selectAll.addEventListener('change', function() {
      visible.forEach(function(row) { if (ui.selectAll.checked) selected.add(row.id); else selected.delete(row.id); });
      renderTabs();
    });
    ui.count = n('span');
    ui.countMuted = n('span', { class: 'muted' });
    var count = n('label', { class: 'selection-count' }, [ui.selectAll, ui.count, ui.countMuted]);
    ui.suspend = button(C.t('ui_common_suspend'), function(event) { run('suspend', selectedRows().filter(function(row) { return !row.asleep; }).map(function(row) { return row.id; }), event.currentTarget); }, { class: 'small', 'data-busy-sensitive': '' }, 'moon');
    ui.wake = button(C.t('ui_common_wake'), function(event) { run('restore', selectedRows().filter(function(row) { return row.asleep; }).map(function(row) { return row.id; }), event.currentTarget); }, { class: 'small', 'data-busy-sensitive': '' }, 'sun');
    ui.keep = menu(C.t('d_keep_awake'), 'clock', function() {
      var ids = selectedRows().map(function(row) { return row.id; });
      var items = [
        menuItem(C.t('d_keep_one_hour'), function() { snooze(ids, { minutes: 60 }); }),
        menuItem(C.t('d_keep_tomorrow'), function() { snooze(ids, { mode: 'tomorrow' }); }),
        menuItem(C.t('d_keep_restart'), function() { snooze(ids, { mode: 'restart' }); })
      ];
      if (selectedRows().some(function(row) { return row.snooze; })) items.push(n('hr'), menuItem(C.t('d_stop_keeping'), function() { snooze(ids, null); }));
      return items;
    });
    ui.move = menu(C.t('d_move_to'), 'folder', function() {
      var ids = selectedRows().map(function(row) { return row.id; });
      var items = data.workspaces.map(function(workspace) { return menuItem(workspace.name, function() { assign(workspace, ids); }, dot(workspace.color)); });
      if (items.length) items.push(n('hr'));
      items.push(menuItem(C.t('d_new_workspace_ellipsis'), function() { newWorkspace(ids); }));
      if (selectedRows().some(function(row) { return row.workspaceId; })) items.push(menuItem(C.t('d_remove_from_workspace'), function() { assign(null, ids); }));
      return items;
    });
    ui.archive = button(C.t('ui_common_archive'), function(event) { run('archive', Array.from(selected), event.currentTarget); }, { class: 'small', 'data-busy-sensitive': '' }, 'archive');
    ui.close = button(C.t('ui_common_close'), function(event) { run('close', Array.from(selected), event.currentTarget); }, { class: 'small danger', 'data-busy-sensitive': '' }, 'x');
    ui.clear = button(C.t('d_clear'), function() { selected.clear(); renderTabs(); }, { class: 'small quiet' });
    ui.actions = n('div', { class: 'button-row' }, [ui.suspend, ui.wake, ui.keep, ui.move, ui.archive, ui.close, ui.clear]);
    ui.bar = n('div', { class: 'selection-bar' }, [count, ui.actions]);
    ui.list = n('ul', { class: 'tab-list', 'aria-label': C.t('d_view_tabs') });
    ui.empty = empty(C.t('d_no_tabs_match'), C.t('d_try_other_filter'));
    return ui;
  }

  function renderTabs() {
    if (contentKey !== 'tabs' || !tabsUi) {
      tabsUi = buildTabsView();
      content.replaceChildren(tabsUi.filters, tabsUi.bar, tabsUi.list, tabsUi.empty);
      contentKey = 'tabs';
      rowNodes.clear();
      headingNodes.clear();
    }
    var ui = tabsUi;
    if (document.activeElement !== ui.search && ui.search.value !== route.query) ui.search.value = route.query;
    ui.status.querySelectorAll('input').forEach(function(input) { input.checked = input.value === route.status; });
    var labels = windowLabels();
    if (route.window !== 'all' && !labels.has(Number(route.window))) route.window = 'all';
    var options = [['all', C.t('d_all_windows')]].concat(Array.from(labels).map(function(pair) { return [String(pair[0]), pair[1] + (pair[0] === data.focusedWindowId ? C.t('d_window_current') : '')]; }));
    var signature = JSON.stringify(options);
    if (ui.windowSelect.dataset.signature !== signature) {
      ui.windowSelect.replaceChildren.apply(ui.windowSelect, options.map(function(option) { return n('option', { value: option[0], text: option[1] }); }));
      ui.windowSelect.dataset.signature = signature;
    }
    ui.windowSelect.value = route.window;
    ui.windowSelect.hidden = labels.size < 2;

    var terms = route.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    visible = data.tabs.filter(function(row) {
      if (route.workspace && row.workspaceId !== route.workspace) return false;
      if (route.window !== 'all' && String(row.windowId) !== route.window) return false;
      if (route.status === 'awake' && row.asleep) return false;
      if (route.status === 'asleep' && !row.asleep) return false;
      if (route.status === 'kept' && !isKept(row)) return false;
      var text = [row.title, row.originalUrl, row.domain, row.groupTitle, row.workspaceName].join(' ').toLocaleLowerCase();
      return terms.every(function(term) { return text.includes(term); });
    });
    var showHeadings = route.window === 'all' && labels.size > 1;
    var nodes = [], lastWindow = null, perWindow = new Map();
    visible.forEach(function(row) { perWindow.set(row.windowId, (perWindow.get(row.windowId) || 0) + 1); });
    if (focusId === null || !visible.some(function(row) { return row.id === focusId; })) focusId = visible.length ? visible[0].id : null;
    visible.forEach(function(row) {
      if (showHeadings && row.windowId !== lastWindow) {
        lastWindow = row.windowId;
        var heading = headingNodes.get(row.windowId) || n('li', { class: 'window-heading', role: 'presentation' });
        heading.textContent = labels.get(row.windowId) + (row.windowId === data.focusedWindowId ? C.t('d_window_heading_current') : '') + ' · ' + C.plural(perWindow.get(row.windowId), 'ui_common_tab', 'ui_common_tabs');
        headingNodes.set(row.windowId, heading);
        nodes.push(heading);
      }
      var item = rowNodes.get(row.id) || createRow();
      rowNodes.set(row.id, item);
      updateRow(item, row);
      nodes.push(item);
    });
    var keep = new Set(nodes);
    Array.from(ui.list.children).forEach(function(child) { if (!keep.has(child)) child.remove(); });
    rowNodes.forEach(function(item, id) { if (!item.isConnected && !keep.has(item)) rowNodes.delete(id); });
    nodes.forEach(function(node, index) { if (ui.list.children[index] !== node) ui.list.insertBefore(node, ui.list.children[index] || null); });
    ui.list.hidden = !visible.length;
    ui.empty.hidden = !!visible.length;
    if (!visible.length) {
      var filtered = route.query || route.status !== 'all' || route.window !== 'all';
      ui.empty.querySelector('h2').textContent = filtered ? C.t('d_no_tabs_match') : route.workspace ? C.t('d_no_tabs_in_workspace') : C.t('d_no_tabs_to_show');
      ui.empty.querySelector('p').textContent = filtered ? C.t('d_try_other_filter') : route.workspace ? C.t('d_workspace_empty_hint') : C.t('d_tabs_empty_hint');
    }

    var picked = selectedRows();
    var shownSelected = visible.filter(function(row) { return selected.has(row.id); }).length;
    ui.bar.classList.toggle('has-selection', picked.length > 0);
    ui.selectAll.checked = visible.length > 0 && shownSelected === visible.length;
    ui.selectAll.indeterminate = shownSelected > 0 && shownSelected < visible.length;
    ui.selectAll.disabled = !visible.length;
    var awake = visible.filter(function(row) { return !row.asleep; }).length;
    ui.count.textContent = picked.length ? picked.length + C.t('d_selected_suffix') : C.plural(visible.length, 'ui_common_tab', 'ui_common_tabs');
    ui.countMuted.textContent = picked.length || !visible.length ? '' : awake === visible.length ? C.t('d_all_awake_muted') : !awake ? C.t('d_all_asleep_muted') : '· ' + awake + C.t('d_awake_muted_separator') + (visible.length - awake) + C.t('d_asleep_muted_suffix');
    ui.actions.hidden = !picked.length;
    ui.suspend.dataset.blocked = String(!picked.some(function(row) { return !row.asleep; }));
    ui.wake.dataset.blocked = String(!picked.some(function(row) { return row.asleep; }));
    updateBusy();
  }

  function createRow() {
    var item = n('li', { class: 'tab-row' });
    var check = n('input', { type: 'checkbox', tabindex: '-1' });
    var favicon = n('img', { class: 'row-favicon', alt: '', width: '16', height: '16', loading: 'lazy' });
    var title = n('button', { type: 'button', class: 'row-title', tabindex: '-1' });
    var siteText = n('span', { class: 'row-site' });
    var sub = n('div', { class: 'row-sub' }, [siteText]);
    var state = n('span', { class: 'state' });
    var action = n('button', { type: 'button', class: 'small row-action', tabindex: '-1', 'data-busy-sensitive': '' });
    item.append(check, favicon, n('div', { class: 'row-main' }, [title, sub]), state, action);
    item._parts = { check: check, favicon: favicon, title: title, site: siteText, sub: sub, state: state, action: action };
    check.addEventListener('change', function() {
      if (check.checked) selected.add(item._row.id); else selected.delete(item._row.id);
      focusId = item._row.id;
      renderTabs();
    });
    title.addEventListener('click', function() { C.focusTab(item._row).catch(errorResult); });
    title.addEventListener('focus', function() { focusId = item._row.id; });
    title.addEventListener('keydown', function(event) { rowKeys(event, item); });
    action.addEventListener('click', function(event) { run(item._row.asleep ? 'restore' : 'suspend', [item._row.id], event.currentTarget); });
    return item;
  }
  function updateRow(item, row) {
    var parts = item._parts;
    item._row = row;
    item.classList.toggle('is-selected', selected.has(row.id));
    item.classList.toggle('is-asleep', row.asleep);
    parts.check.checked = selected.has(row.id);
    parts.check.setAttribute('aria-label', C.t('d_select_tab') + tabTitle(row));
    var icon = C.favicon(row.originalUrl);
    if (parts.favicon.getAttribute('src') !== icon) parts.favicon.src = icon;
    parts.title.textContent = tabTitle(row);
    parts.title.title = C.t('d_go_to_tab') + tabTitle(row);
    var focusable = row.id === focusId;
    parts.title.tabIndex = focusable ? 0 : -1;
    parts.action.tabIndex = focusable ? 0 : -1;
    parts.site.textContent = site(row.originalUrl);
    parts.site.title = row.originalUrl;
    var tags = [];
    var workspace = row.workspaceId && workspaceById(row.workspaceId);
    if (workspace && route.workspace !== workspace.id) tags.push(n('span', { class: 'tag' }, [dot(workspace.color), workspace.name]));
    if (row.groupTitle) tags.push(n('span', { class: 'tag' }, [dot(row.groupColor), row.groupTitle]));
    if (row.pinned) tags.push(n('span', { class: 'tag', text: C.t('ui_common_pinned') }));
    if (row.audible) tags.push(n('span', { class: 'tag', text: C.t('ui_common_playing_audio') }));
    if (row.dirty && !row.asleep) tags.push(n('span', { class: 'tag warn', text: C.t('ui_common_unsaved_typing') }));
    if (row.snooze && !row.asleep) tags.push(n('span', { class: 'tag warn', text: C.t('d_kept_awake_tag') + until(row.snooze) }));
    if ((row.protectionReasons || []).includes('Always keep awake')) tags.push(n('span', { class: 'tag warn', text: C.t('d_site_always_awake') }));
    var signature = tags.map(function(tag) { return tag.textContent; }).join('|');
    if (parts.sub.dataset.tags !== signature) {
      Array.from(parts.sub.children).slice(1).forEach(function(child) { child.remove(); });
      tags.forEach(function(tag) { parts.sub.appendChild(tag); });
      parts.sub.dataset.tags = signature;
    }
    // The action button already says Suspend or Wake; only call out the states worth noticing.
    parts.state.textContent = row.asleep ? C.t('d_filter_asleep') : row.status === 'loading' ? C.t('ui_common_loading') : '';
    parts.state.className = 'state ' + (row.asleep ? 'asleep' : row.status === 'loading' ? 'loading' : '');
    parts.action.replaceChildren(C.icon(row.asleep ? 'sun' : 'moon'), row.asleep ? C.t('ui_common_wake') : C.t('ui_common_suspend'));
    parts.action.setAttribute('aria-label', (row.asleep ? 'Wake ' : 'Suspend ') + tabTitle(row));
  }
  function rowKeys(event, item) {
    var index = visible.findIndex(function(row) { return row.id === item._row.id; });
    var target;
    if (event.key === 'ArrowDown') target = Math.min(visible.length - 1, index + 1);
    else if (event.key === 'ArrowUp') target = Math.max(0, index - 1);
    else if (event.key === 'Home') target = 0;
    else if (event.key === 'End') target = visible.length - 1;
    if (target !== undefined) {
      event.preventDefault();
      focusId = visible[target].id;
      renderTabs();
      rowNodes.get(focusId)._parts.title.focus();
    } else if (event.key === ' ') {
      event.preventDefault();
      if (selected.has(item._row.id)) selected.delete(item._row.id); else selected.add(item._row.id);
      renderTabs();
    } else if (event.key.toLowerCase() === 'a' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      visible.forEach(function(row) { selected.add(row.id); });
      renderTabs();
    }
  }
  async function snooze(ids, value) {
    var result = await operation(value ? 'snooze.set' : 'snooze.clear', Object.assign({ tabIds: ids }, value || {}));
    if (result) showResult(value ? C.t('d_keeping', C.plural(result.changed.length, 'ui_common_tab', 'ui_common_tabs'), until(result)) : C.t('d_stopped_keeping', C.plural(result.changed.length, 'ui_common_tab', 'ui_common_tabs')));
  }
  async function assign(workspace, ids) {
    var result = await operation('workspace.assign', { id: workspace ? workspace.id : null, tabIds: ids });
    if (!result) return;
    selected.clear();
    showResult(workspace ? C.t('d_moved_to_workspace', C.plural(result.changed.length, 'ui_common_tab', 'ui_common_tabs'), workspace.name) : C.t('d_removed') + C.plural(result.changed.length, 'ui_common_tab', 'ui_common_tabs') + C.t('d_removed_from_workspace'), { skipped: result.skipped });
    render();
  }
  function unusedColor() {
    var used = new Set(data.workspaces.map(function(workspace) { return workspace.color; }));
    return COLORS.find(function(color) { return !used.has(color); }) || COLORS[data.workspaces.length % COLORS.length];
  }
  async function newWorkspace(ids) {
    var input = n('input', { type: 'text', maxlength: '60', placeholder: C.t('d_workspace_name_example'), required: '' });
    var accepted = await C.confirm({ title: C.t('ui_common_new_workspace'), text: ids.length ? C.t('d_workspace_create_hint', C.plural(ids.length, 'ui_common_selected_tab', 'ui_common_selected_tabs')) : '', detail: C.field(C.t('ui_common_name'), input), accept: C.t('ui_common_create_workspace'), focus: input });
    var name = input.value.trim();
    if (!accepted || !name) return;
    var result = await operation('workspace.create', { name: name, color: unusedColor(), tabIds: ids });
    if (!result) return;
    selected.clear();
    showResult(C.t('d_created') + name + (ids.length ? C.t('d_created_with') + C.plural((result.changed || []).length, 'ui_common_tab', 'ui_common_tabs') + C.t('ui_common_sentence_end') : '.'));
    render();
  }

  /* ---------- Duplicates ---------- */
  function survivorOf(group) {
    var key = group.workspaceId + '|' + group.url;
    var choice = duplicateChoice.get(key);
    if (!group.tabs.some(function(row) { return row.id === choice; })) choice = group.recommendedSurvivorId || group.tabs[0].id;
    duplicateChoice.set(key, choice);
    return choice;
  }
  async function closeDuplicates(groups, trigger) {
    var plans = groups.map(function(group) { return { survivorId: survivorOf(group), tabIds: group.tabs.map(function(row) { return row.id; }) }; });
    var extra = plans.reduce(function(total, plan) { return total + plan.tabIds.length - 1; }, 0);
    if (!await C.confirm({ title: C.t('d_close_copies_title', C.plural(extra, 'ui_common_extra_copy', 'ui_common_extra_copies')), text: C.t('d_close_copies_confirm'), accept: C.t('d_close_copies_accept', C.plural(extra, 'ui_common_copy', 'ui_common_copies')), destructive: true })) return;
    var result = await operation('duplicates.merge', { groups: plans }, trigger);
    if (!result) return;
    var outcome = describe('close', result);
    showResult(outcome.text, { skipped: outcome.skipped, undo: outcome.changed > 0 });
  }
  function renderDuplicates() {
    contentKey = 'duplicates';
    var groups = data.duplicates || [];
    if (!groups.length) return content.replaceChildren(empty(C.t('d_no_duplicates'), C.t('d_no_duplicates_hint')));
    var extra = groups.reduce(function(total, group) { return total + group.tabs.length - 1; }, 0);
    var summary = n('div', { class: 'panel inline-form summary-bar' }, [n('p', { class: 'muted', text: C.plural(groups.length, 'ui_common_page', 'ui_common_pages') + C.t('d_open_more_than_once') + C.plural(extra, 'ui_common_extra_copy', 'ui_common_extra_copies') + C.t('ui_common_sentence_end') }), button(C.t('d_close_all_extra'), function(event) { closeDuplicates(groups, event.currentTarget); }, { class: 'primary', 'data-busy-sensitive': '' })]);
    var list = n('ul', { class: 'record-list' });
    groups.forEach(function(group, index) {
      var keep = survivorOf(group);
      var key = group.workspaceId + '|' + group.url;
      var item = n('li', { class: 'record' }, [
        n('div', { class: 'record-heading' }, [n('h2', {}, [n('img', { class: 'row-favicon', src: C.favicon(group.url), alt: '' }), tabTitle(group.tabs[0])]), n('span', { class: 'tag', text: group.tabs.length + C.t('d_copies_count') })]),
        n('p', { class: 'record-url', text: group.url }),
        n('p', { class: 'muted', text: C.t('d_keep_this_copy') })
      ]);
      group.tabs.forEach(function(row) {
        var input = n('input', { type: 'radio', name: 'duplicate-' + index, value: row.id, checked: keep === row.id });
        input.addEventListener('change', function() { duplicateChoice.set(key, row.id); });
        var facts = [windowLabels().get(row.windowId), C.t('d_tab_fact') + (Number(row.index) + 1), row.asleep ? C.t('d_asleep_fact') : C.t('d_awake_fact')];
        if (row.pinned) facts.push(C.t('d_pinned_fact'));
        if (row.dirty) facts.push(C.t('d_has_unsaved_typing'));
        if (row.id === group.recommendedSurvivorId) facts.push(C.t('d_recommended_fact'));
        item.appendChild(n('label', { class: 'choice' }, [input, n('span', { text: tabTitle(row) }, [n('small', { text: facts.join(' · ') })])]));
      });
      item.appendChild(n('div', { class: 'button-row' }, [button(C.t('d_close_copies_accept', C.plural(group.tabs.length - 1, 'ui_common_extra_copy', 'ui_common_extra_copies')), function(event) { closeDuplicates([group], event.currentTarget); }, { 'data-busy-sensitive': '' })]));
      list.appendChild(item);
    });
    content.replaceChildren(summary, list);
  }

  /* ---------- Workspaces ---------- */
  function workspaceSummary(workspace) {
    var open = data.tabs.filter(function(row) { return row.workspaceId === workspace.id; });
    var asleep = open.filter(function(row) { return row.asleep; }).length;
    var openUids = new Set(open.map(function(row) { return row.uid; }));
    var closed = (workspace.savedTabs || []).filter(function(entry) { return !openUids.has(entry.uid); }).length;
    var parts = [C.plural(open.length, 'ui_common_tab', 'ui_common_tabs') + C.t('d_workspace_open') + (!open.length ? '' : asleep === 0 ? C.t('d_all_awake_paren') : asleep === open.length ? C.t('d_all_asleep_paren') : ' (' + asleep + C.t('d_asleep_count_paren'))];
    if (closed) parts.push(closed + C.t('d_saved_not_open'));
    var minutes = workspace.policy && workspace.policy.suspendMinutes;
    if (minutes != null) parts.push(Number(minutes) === 0 ? C.t('d_never_suspends') : C.t('d_suspends_after', timerLabel(minutes)));
    return parts.join(' · ');
  }
  function workspaceButtons(workspace, compact) {
    var current = data.currentWorkspaceId === workspace.id;
    var buttons = [
      button(current ? C.t('d_switch_here') : C.t('d_switch_to'), function(event) { switchWorkspace(workspace, event.currentTarget); }, { class: 'primary small', 'data-busy-sensitive': '', title: C.t('d_switch_here_title') }, 'sun'),
      button(C.t('d_put_to_sleep'), function(event) { hibernate(workspace, event.currentTarget); }, { class: 'small', 'data-busy-sensitive': '' }, 'moon')
    ];
    if (!compact) buttons.push(
      button(C.t('d_show_tabs'), function() { navigate('tabs', workspace.id); }, { class: 'small' }),
      button(C.t('ui_common_edit'), function() { editing = workspace.id; renderWorkspaces(); var input = content.querySelector('.panel input'); if (input) input.focus(); }, { class: 'small' }),
      button(C.t('ui_common_delete'), function(event) { deleteWorkspace(workspace, event.currentTarget); }, { class: 'small danger', 'data-busy-sensitive': '' })
    );
    return buttons;
  }
  async function switchWorkspace(workspace, trigger) {
    var result = await operation('workspace.switch', { id: workspace.id }, trigger);
    if (!result) return;
    var woke = (result.restored || []).length + ((result.awakened && result.awakened.changed) || []).length;
    var slept = (result.changed || []).length;
    var skipped = (result.skipped || []).filter(function(row) { return !(row.reasons || []).every(function(reason) { return IGNORED.includes(reason); }); });
    if (!result.switched) return showResult(C.t('d_could_not_switch', workspace.name, (result.errors || [])[0] && result.errors[0].reasons ? result.errors[0].reasons.map(C.reasonText).join(C.t('ui_common_comma')) : C.t('d_tabs_not_opened')), { error: true, skipped: skipped });
    var text = C.t('d_switched_to') + workspace.name + C.t('ui_common_sentence_end');
    if (woke) text += C.t('d_woke_prefix') + C.plural(woke, 'ui_common_tab', 'ui_common_tabs') + C.t('ui_common_sentence_end');
    if (slept) text += C.t('d_put_from_other', C.plural(slept, 'ui_common_tab', 'ui_common_tabs'));
    if (skipped.length) text += ' ' + C.plural(skipped.length, 'ui_common_tab', 'ui_common_tabs') + C.t('d_stayed_awake_suffix');
    showResult(text, { skipped: skipped, undo: slept > 0 });
  }
  async function hibernate(workspace, trigger) {
    var result = await operation('workspace.hibernate', { id: workspace.id }, trigger);
    if (!result) return;
    var outcome = describe('suspend', result);
    var text = outcome.changed ? C.t('d_hibernate_result', C.plural(outcome.changed, 'ui_common_tab', 'ui_common_tabs'), workspace.name) : C.t('d_nothing_in_workspace', workspace.name);
    if (outcome.skipped.length) text += ' ' + C.plural(outcome.skipped.length, 'ui_common_tab', 'ui_common_tabs') + C.t('d_stayed_awake_suffix');
    showResult(text, { skipped: outcome.skipped, undo: outcome.changed > 0, force: outcome.force });
  }
  async function deleteWorkspace(workspace, trigger) {
    var targets = [['', C.t('d_no_workspace_option')]].concat(data.workspaces.filter(function(item) { return item.id !== workspace.id; }).map(function(item) { return [item.id, item.name]; }));
    var reassign = C.select(targets, '');
    var accepted = await C.confirm({ title: C.t('d_delete_workspace_title', workspace.name), text: C.t('d_delete_workspace_hint'), detail: C.field(C.t('d_move_tabs_to'), reassign), accept: C.t('d_delete_workspace'), destructive: true });
    if (!accepted) return;
    var result = await operation('workspace.delete', { id: workspace.id, reassignToId: reassign.value || null }, trigger);
    if (result) showResult(C.t('d_deleted') + workspace.name + C.t('ui_common_sentence_end') + (result.archivedId ? C.t('d_closed_tabs_archived') : ''));
  }
  function workspaceEditor(workspace) {
    var policy = workspace && workspace.policy || {};
    var legacy = data.legacySettings || {};
    var form = n('form', { class: 'panel' });
    var name = n('input', { type: 'text', maxlength: '60', required: '', value: workspace ? workspace.name : '', placeholder: C.t('d_workspace_name_example_short') });
    var color = workspace ? workspace.color : unusedColor();
    var swatches = n('div', { class: 'swatches', role: 'radiogroup', 'aria-label': C.t('ui_common_color') });
    COLORS.forEach(function(value) {
      swatches.appendChild(n('label', { title: value }, [n('input', { type: 'radio', name: 'workspace-color', value: value, checked: value === color, 'aria-label': value }), n('span', { class: 'dot ' + colorClass(value) })]));
    });
    var timer = C.select([['', C.t('d_same_as_settings_with') + timerLabel(legacy.gsTimeToSuspend) + ')']].concat(TIMER_OPTIONS), policy.suspendMinutes == null ? '' : String(policy.suspendMinutes));
    var rules = {};
    var more = n('details', {}, [n('summary', { text: C.t('d_more_rules') })]);
    var grid = n('div', { class: 'form-grid' });
    [['ignorePinned', C.t('d_keep_pinned_awake')], ['ignoreAudio', C.t('d_keep_audio_awake')], ['ignoreForms', C.t('d_keep_forms_awake')], ['ignoreActive', C.t('d_keep_active_awake')]].forEach(function(pair) {
      rules[pair[0]] = C.select([['', C.t('d_same_as_settings')], ['true', C.t('ui_common_yes')], ['false', C.t('ui_common_no')]], policy[pair[0]] == null ? '' : String(policy[pair[0]]));
      grid.appendChild(C.field(pair[1], rules[pair[0]]));
    });
    rules.countEnabled = C.select([['', C.t('d_same_as_settings')], ['true', C.t('ui_common_on')], ['false', C.t('ui_common_off')]], policy.countEnabled == null ? '' : String(policy.countEnabled));
    var limit = n('input', { type: 'number', min: '2', step: '1', value: policy.awakeLimit == null ? '' : policy.awakeLimit, placeholder: String(data.settings.awakeLimit) });
    var target = n('input', { type: 'number', min: '1', step: '1', value: policy.awakeTarget == null ? '' : policy.awakeTarget, placeholder: String(data.settings.awakeTarget) });
    grid.append(C.field(C.t('d_tab_limit_workspace'), rules.countEnabled), C.field(C.t('d_most_awake'), limit), C.field(C.t('d_awake_target_workspace'), target));
    more.appendChild(grid);
    var error = n('p', { class: 'error-text', hidden: true });
    var save = n('button', { type: 'submit', class: 'primary', text: workspace ? C.t('ui_common_save') : C.t('ui_common_create_workspace') });
    form.append(n('h2', { text: workspace ? C.t('d_edit_prefix') + workspace.name : C.t('ui_common_new_workspace') }), n('div', { class: 'form-grid' }, [C.field(C.t('ui_common_name'), name), C.field(C.t('d_suspend_its_tabs_after'), timer)]), n('div', { class: 'field' }, [n('span', { text: C.t('ui_common_color') }), swatches]), more, error, n('div', { class: 'button-row' }, [save, C.button(C.t('ui_common_cancel'), function() { editing = null; renderWorkspaces(); })]));
    form.addEventListener('submit', async function(event) {
      event.preventDefault();
      if (!name.value.trim()) { name.focus(); return; }
      var updated = { suspendMinutes: timer.value === '' ? null : Number(timer.value), awakeLimit: limit.value === '' ? null : Number(limit.value), awakeTarget: target.value === '' ? null : Number(target.value) };
      Object.keys(rules).forEach(function(key) { updated[key] = rules[key].value === '' ? null : rules[key].value === 'true'; });
      var effectiveLimit = updated.awakeLimit == null ? data.settings.awakeLimit : updated.awakeLimit;
      var effectiveTarget = updated.awakeTarget == null ? data.settings.awakeTarget : updated.awakeTarget;
      if (effectiveTarget >= effectiveLimit) { error.textContent = C.t('d_keep_fewer_awake'); error.hidden = false; more.open = true; target.focus(); return; }
      var payload = { name: name.value.trim(), color: swatches.querySelector('input:checked').value, policy: updated };
      if (workspace) payload.id = workspace.id;
      var result = await operation(workspace ? 'workspace.update' : 'workspace.create', payload, save);
      if (!result) return;
      editing = null;
      showResult(workspace ? C.t('d_saved_prefix') + payload.name + C.t('ui_common_sentence_end') : C.t('d_created') + payload.name + C.t('d_created_hint') + payload.name + C.t('d_to_add_them'));
      render();
    });
    return form;
  }
  function renderWorkspaces() {
    contentKey = 'workspaces';
    $('view-actions').replaceChildren(button(C.t('ui_common_new_workspace'), function() { editing = 'new'; renderWorkspaces(); var input = content.querySelector('.panel input'); if (input) input.focus(); }, { class: 'primary' }));
    var children = [];
    if (editing === 'new') children.push(workspaceEditor(null));
    if (!data.workspaces.length && editing !== 'new') children.push(empty(C.t('d_no_workspaces'), C.t('d_workspace_explainer')));
    var list = n('ul', { class: 'record-list' });
    data.workspaces.forEach(function(workspace) {
      if (editing === workspace.id) { list.appendChild(n('li', {}, [workspaceEditor(workspace)])); return; }
      var current = data.currentWorkspaceId === workspace.id;
      var open = data.tabs.filter(function(row) { return row.workspaceId === workspace.id; });
      var status = current ? 'Current' : workspace.hibernated || (open.length && open.every(function(row) { return row.asleep; })) ? 'Asleep' : open.length ? 'Awake' : 'Not open';
      var statusKey = { Current: 'ui_common_current', Asleep: 'ui_common_asleep', Awake: 'ui_common_awake', 'Not open': 'ui_common_not_open' }[status];
      list.appendChild(n('li', { class: 'record' }, [
        n('div', { class: 'record-heading' }, [n('h2', {}, [dot(workspace.color), workspace.name]), n('span', { class: 'state ' + (status === 'Asleep' ? 'asleep' : status === 'Not open' ? 'loading' : 'awake'), text: C.t(statusKey) })]),
        n('p', { class: 'record-meta', text: workspaceSummary(workspace) }),
        n('div', { class: 'button-row' }, workspaceButtons(workspace, false))
      ]));
    });
    if (data.workspaces.length) children.push(list);
    content.replaceChildren.apply(content, children);
    updateBusy();
  }

  /* ---------- Snapshots ---------- */
  function tabsDetails(entries) {
    var detail = n('details', {}, [n('summary', { text: C.t('d_show_count') + C.plural(entries.length, 'ui_common_tab', 'ui_common_tabs') })]);
    detail.addEventListener('toggle', function() {
      if (!detail.open || detail.children.length > 1) return;
      detail.appendChild(n('ul', { class: 'record-tabs' }, entries.map(function(entry) { return n('li', { text: tabTitle(entry) + ' — ' + site(entry.originalUrl || entry.url) }); })));
    });
    return detail;
  }
  function renderSnapshots() {
    contentKey = 'snapshots';
    var settings = data.settings;
    var label = n('input', { type: 'text', maxlength: '100', placeholder: C.t('d_snapshot_name_optional'), 'aria-label': C.t('d_snapshot_name_aria') });
    var saveButton = n('button', { type: 'submit', class: 'primary', text: C.t('d_save_snapshot_now'), 'data-busy-sensitive': '' });
    var form = n('form', { class: 'panel' }, [n('div', { class: 'inline-form' }, [label, saveButton]), n('p', { class: 'muted form-note' }, [settings.snapshotEnabled ?
      C.t('d_auto_snapshots_on', timerLabel(settings.snapshotIntervalMinutes), settings.snapshotKeep) :
      C.t('d_auto_snapshots_off'), n('a', { href: 'options.html#snapshots', text: settings.snapshotEnabled ? C.t('ui_common_change') : C.t('ui_common_turn_on') })])]);
    form.addEventListener('submit', async function(event) {
      event.preventDefault();
      var result = await operation('snapshot.create', { label: label.value.trim() }, saveButton);
      if (result) showResult(C.t('d_saved_quote') + result.label + C.t('d_quote_with') + C.plural(result.tabs.length, 'ui_common_tab', 'ui_common_tabs') + C.t('ui_common_sentence_end'));
    });
    var snapshots = (data.snapshots || []).slice().sort(function(a, b) { return b.createdAt - a.createdAt; });
    var children = [form];
    if (!snapshots.length) {
      children.push(empty(C.t('d_no_snapshots'), C.t('d_snapshot_explainer')));
      return content.replaceChildren.apply(content, children);
    }
    var list = n('ul', { class: 'record-list' });
    snapshots.forEach(function(snapshot) {
      list.appendChild(n('li', { class: 'record' }, [
        n('div', { class: 'record-heading' }, [n('h2', { text: snapshot.label || C.t('ui_common_snapshot') })]),
        n('p', { class: 'record-meta', text: when(snapshot.createdAt) + ' · ' + C.plural(snapshot.tabs.length, 'ui_common_tab', 'ui_common_tabs') + (snapshot.reason === 'scheduled' ? C.t('d_automatic_suffix') : '') }),
        n('div', { class: 'button-row' }, [
          button(C.t('d_reopen_missing'), function(event) { restoreSnapshot(snapshot, event.currentTarget); }, { class: 'small primary', 'data-busy-sensitive': '', title: C.t('d_reopen_snapshot_title') }),
          button(C.t('ui_common_delete'), async function(event) {
            var trigger = event.currentTarget;
            if (!await C.confirm({ title: C.t('d_delete_snapshot_confirm'), text: C.t('d_delete_snapshot_hint'), accept: C.t('d_delete_snapshot'), destructive: true })) return;
            if (await operation('snapshot.delete', { id: snapshot.id }, trigger)) showResult(C.t('d_snapshot_deleted'));
          }, { class: 'small danger', 'data-busy-sensitive': '' })
        ]),
        tabsDetails(snapshot.tabs)
      ]));
    });
    children.push(list);
    if (snapshots.length >= 2) children.push(compareSection(snapshots));
    content.replaceChildren.apply(content, children);
    updateBusy();
  }
  async function restoreSnapshot(snapshot, trigger) {
    var result = await operation('snapshot.restore', { id: snapshot.id }, trigger);
    if (!result) return;
    var reopened = (result.created || []).length;
    var text = reopened ? C.t('d_reopened', C.plural(reopened, 'ui_common_tab', 'ui_common_tabs'), snapshot.label, reopened === 1 ? C.t('d_snapshot_asleep_single') : C.t('d_snapshot_asleep_plural')) : C.t('d_snapshot_all_open');
    if (result.alreadyOpen && reopened) text += ' ' + C.plural(result.alreadyOpen, 'ui_common_tab', 'ui_common_tabs') + C.t('d_already_open_suffix');
    showResult(text, { skipped: result.skipped, undo: reopened > 0 });
  }
  function compareSection(snapshots) {
    var options = snapshots.map(function(snapshot) { return [snapshot.id, (snapshot.label || C.t('ui_common_snapshot')) + ' — ' + when(snapshot.createdAt)]; });
    if (!snapshots.some(function(item) { return item.id === compareState.before; })) compareState.before = snapshots[1].id;
    if (!snapshots.some(function(item) { return item.id === compareState.after; })) compareState.after = snapshots[0].id;
    var before = C.select(options, compareState.before), after = C.select(options, compareState.after);
    before.addEventListener('change', function() { compareState.before = before.value; });
    after.addEventListener('change', function() { compareState.after = after.value; });
    var output = n('div');
    var section = n('details', { class: 'panel' }, [n('summary', { text: C.t('d_compare_snapshots') }), n('div', { class: 'form-grid' }, [C.field(C.t('ui_common_older'), before), C.field(C.t('ui_common_newer'), after)]), C.button(C.t('d_compare'), async function() {
      if (before.value === after.value) { output.replaceChildren(n('p', { class: 'error-text', text: C.t('d_choose_two_snapshots') })); return; }
      try {
        var diff = await C.request('snapshot.compare', { beforeId: before.value, afterId: after.value });
        var parts = [n('p', { class: 'diff-summary', text: diff.added.length + C.t('d_added_separator') + diff.removed.length + C.t('d_removed_separator') + diff.changed.length + C.t('d_changed_separator') + diff.unchangedCount + C.t('d_unchanged_suffix') })];
        [[C.t('ui_common_added'), diff.added], [C.t('ui_common_removed'), diff.removed]].forEach(function(pair) {
          if (pair[1].length) parts.push(n('h3', { text: pair[0] }), n('ul', { class: 'record-tabs' }, pair[1].map(function(entry) { return n('li', { text: tabTitle(entry) + ' — ' + site(entry.originalUrl || entry.url) }); })));
        });
        if (diff.changed.length) parts.push(n('h3', { text: C.t('ui_common_moved_or_changed') }), n('ul', { class: 'record-tabs' }, diff.changed.map(function(change) { return n('li', { text: tabTitle(change.after) + ' — ' + change.fields.map(function(field) { return FIELD_KEYS[field] ? C.t(FIELD_KEYS[field]) : field; }).join(C.t('ui_common_comma')) }); })));
        output.replaceChildren.apply(output, parts);
      } catch (error) { output.replaceChildren(n('p', { class: 'error-text', text: error.message })); }
    }), output]);
    section.open = !!output.children.length;
    return section;
  }

  /* ---------- Archive ---------- */
  function renderArchive() {
    contentKey = 'archive';
    var archives = (data.archive || []).slice().sort(function(a, b) { return b.createdAt - a.createdAt; });
    if (!archives.length) return content.replaceChildren(empty(C.t('d_nothing_archived'), C.t('d_archive_explainer')));
    var list = n('ul', { class: 'record-list' });
    archives.forEach(function(entry) {
      list.appendChild(n('li', { class: 'record' }, [
        n('div', { class: 'record-heading' }, [n('h2', { text: entry.label || C.t('ui_common_archived_tabs') })]),
        n('p', { class: 'record-meta', text: when(entry.createdAt) + ' · ' + C.plural(entry.tabs.length, 'ui_common_tab', 'ui_common_tabs') }),
        n('div', { class: 'button-row' }, [
          button(C.t('ui_common_restore'), async function(event) {
            var result = await operation('archive.restore', { id: entry.id }, event.currentTarget);
            if (result) showResult(C.t('d_restored') + C.plural((result.restored || []).length, 'ui_common_tab', 'ui_common_tabs') + C.t('ui_common_sentence_end') + (result.remaining ? ' ' + C.plural(result.remaining, 'ui_common_tab', 'ui_common_tabs') + C.t('d_could_not_restore') : ''), { skipped: result.skipped, undo: (result.changed || []).length > 0 });
          }, { class: 'small primary', 'data-busy-sensitive': '' }),
          button(C.t('ui_common_delete'), async function(event) {
            var trigger = event.currentTarget;
            if (!await C.confirm({ title: C.t('d_delete_archive_confirm'), text: C.t('d_delete_archive_hint'), accept: C.t('ui_common_delete'), destructive: true })) return;
            if (await operation('archive.delete', { id: entry.id }, trigger)) showResult(C.t('d_archive_deleted'));
          }, { class: 'small danger', 'data-busy-sensitive': '' })
        ]),
        tabsDetails(entry.tabs)
      ]));
    });
    content.replaceChildren(list);
    updateBusy();
  }

  /* ---------- Page-level events ---------- */
  $('undo-button').addEventListener('click', async function(event) {
    var result = await operation('action.undo', {}, event.currentTarget);
    if (!result) return;
    var changed = (result.changed || []).length;
    showResult(changed ? C.t('ui_common_undone') + C.plural(changed, 'ui_common_tab', 'ui_common_tabs') + C.t('d_back_as_it_was') + (changed === 1 ? C.t('ui_common_back_as_it_was') : C.t('ui_common_back_as_they_were')) + C.t('ui_common_sentence_end') : C.t('ui_common_nothing_left_to_undo'), { skipped: result.skipped });
  });
  $('result-undo').addEventListener('click', function(event) { $('undo-button').click(); event.currentTarget.hidden = true; });
  $('result-force').addEventListener('click', function(event) { if (force) run(force.action, force.ids, event.currentTarget, { ignoreDrafts: true, confirmed: true }); });
  $('result-dismiss').addEventListener('click', function() { $('result').hidden = true; });
  document.addEventListener('click', function(event) {
    document.querySelectorAll('details.menu[open]').forEach(function(menuElement) { if (!menuElement.contains(event.target)) menuElement.open = false; });
  });
  document.addEventListener('keydown', function(event) {
    if (event.key === 'Escape') {
      var open = document.querySelector('details.menu[open]');
      if (open) { open.open = false; open.querySelector('summary').focus(); return; }
      if (route.view === 'tabs' && selected.size && !document.querySelector('dialog[open]')) { selected.clear(); renderTabs(); }
      return;
    }
    if (route.view === 'tabs' && tabsUi) C.searchKeys(event, tabsUi.search);
  });
  C.subscribe(refresh);
  var interval = setInterval(function() { if (!document.hidden) refresh(); }, 15000);
  window.addEventListener('pagehide', function() { clearInterval(interval); });
  window.addEventListener('focus', refresh);
  refresh();
})();
