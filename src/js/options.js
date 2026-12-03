/* global workbenchClient, legacyUi */
(function() {
  'use strict';
  legacyUi.localise(document);
  var C = workbenchClient, n = C.node;
  var TIMER = [['0.33', C.t('ui_common_20_seconds')], ['1', C.t('ui_common_1_minute')], ['5', C.t('ui_common_5_minutes')], ['10', C.t('ui_common_10_minutes')], ['15', C.t('ui_common_15_minutes')], ['30', C.t('ui_common_30_minutes')], ['60', C.t('ui_common_hour')], ['120', C.t('ui_common_2_hours')], ['240', C.t('ui_common_4_hours')], ['360', C.t('ui_common_6_hours')], ['720', C.t('ui_common_12_hours')], ['1440', C.t('ui_common_1_day')], ['2880', C.t('ui_common_2_days')], ['4320', C.t('ui_common_3_days')], ['10080', C.t('ui_common_1_week')], ['20160', C.t('ui_common_2_weeks')], ['0', C.t('ui_common_never_only_on_request')]];
  var screenshotsOn = function(values) { return values.legacy.screenCapture !== '0'; };
  var SECTIONS = [
    { id: 'suspension', title: C.t('o_section_suspension'), text: C.t('o_section_suspension_desc'), settings: [
      { key: 'gsTimeToSuspend', type: 'select', options: TIMER, label: C.t('o_suspend_after') },
      { key: 'gsDontSuspendPinned', type: 'switch', label: C.t('d_keep_pinned_awake') },
      { key: 'gsDontSuspendForms', type: 'switch', label: C.t('d_keep_forms_awake'), help: C.t('o_forms_help') },
      { key: 'gsDontSuspendAudio', type: 'switch', label: C.t('d_keep_audio_awake') },
      { key: 'gsDontSuspendActiveTabs', type: 'switch', label: C.t('o_keep_active_window') },
      { key: 'onlineCheck', type: 'switch', label: C.t('o_offline'), help: C.t('o_offline_help') },
      { key: 'batteryCheck', type: 'switch', label: C.t('o_plugged_in') }
    ] },
    { id: 'sites', title: C.t('o_section_sites'), text: C.t('o_section_sites_desc'), settings: [
      { key: 'gsWhitelist', type: 'textarea', label: C.t('o_whitelist_lines'), help: C.t('o_whitelist_help') }
    ], extra: whitelistTest },
    { id: 'limit', title: C.t('ui_client_tab_limit'), text: C.t('o_section_limit_desc'), settings: [
      { key: 'countEnabled', source: 'workbench', type: 'switch', label: C.t('o_limit_enabled') },
      { key: 'awakeLimit', source: 'workbench', type: 'number', min: 2, max: 10000, label: C.t('d_most_awake'), when: function(values) { return values.workbench.countEnabled; } },
      { key: 'awakeTarget', source: 'workbench', type: 'number', min: 1, max: 9999, label: C.t('o_awake_target'), help: C.t('o_awake_target_help'), when: function(values) { return values.workbench.countEnabled; } }
    ], extra: enforceButton },
    { id: 'snapshots', title: C.t('o_section_snapshots'), text: C.t('o_section_snapshots_desc'), settings: [
      { key: 'snapshotEnabled', source: 'workbench', type: 'switch', label: C.t('o_snapshot_auto') },
      { key: 'snapshotIntervalMinutes', source: 'workbench', type: 'select', number: true, options: [['60', C.t('o_every_hour')], ['240', C.t('o_every_4_hours')], ['720', C.t('o_every_12_hours')], ['1440', C.t('o_every_day')], ['10080', C.t('o_every_week')]], label: C.t('o_how_often'), when: function(values) { return values.workbench.snapshotEnabled; } },
      { key: 'snapshotKeep', source: 'workbench', type: 'number', min: 1, max: 100, label: C.t('o_how_many_keep'), help: C.t('o_snapshot_keep_help'), when: function(values) { return values.workbench.snapshotEnabled; } }
    ], extra: function(section) { section.appendChild(n('p', { class: 'form-note' }, [n('a', { href: 'dashboard.html?view=snapshots', text: C.t('o_see_snapshots') })])); } },
    { id: 'appearance', title: C.t('o_section_appearance'), settings: [
      { key: 'theme', source: 'workbench', type: 'select', options: [['system', C.t('o_match_system')], ['light', C.t('ui_common_light')], ['dark', C.t('ui_common_dark')]], label: C.t('ui_common_theme'), help: C.t('o_theme_help') },
      { key: 'gsTheme', type: 'select', options: [['light', C.t('ui_common_light')], ['dark', C.t('ui_common_dark')]], label: C.t('o_sleeping_tab_page') },
      { key: 'screenCapture', type: 'select', options: [['0', C.t('o_no_screenshot')], ['1', C.t('o_visible_part')], ['2', C.t('o_whole_page')]], label: C.t('o_screenshot'), help: C.t('o_screenshot_help') },
      { key: 'screenCaptureForce', type: 'switch', label: C.t('o_high_quality_screenshots'), help: C.t('o_high_quality_help'), when: screenshotsOn },
      { key: 'cleanScreencaps', type: 'switch', label: C.t('o_hide_ads'), help: C.t('o_hide_ads_help'), when: screenshotsOn }
    ] },
    { id: 'advanced', title: C.t('o_section_advanced'), settings: [
      { key: 'gsUnsuspendOnFocus', type: 'switch', label: C.t('o_wake_on_focus') },
      { key: 'gsIgnoreCache', type: 'switch', label: C.t('o_reload_fresh'), help: C.t('o_reload_fresh_help') },
      { key: 'discardAfterSuspend', type: 'switch', label: C.t('o_browser_unload'), help: C.t('o_browser_unload_help') },
      { key: 'suspendInPlaceOfDiscard', type: 'switch', label: C.t('o_suspend_instead_of_discard'), help: C.t('o_suspend_instead_of_discard_help') },
      { key: 'gsAddContextMenu', type: 'switch', label: C.t('o_context_menu') },
      { key: 'gsSyncSettings', type: 'switch', label: C.t('o_sync_settings'), help: C.t('o_sync_settings_help') }
    ] }
  ];

  var data = null, info = null, built = false, loading = false;
  var controls = [], enforce = null;

  function values() { return { legacy: data.legacySettings, workbench: data.settings }; }
  function managed(setting) { return setting.source !== 'workbench' && info.managedKeys.includes(setting.key); }
  function status(section, text, kind) {
    var element = section.querySelector('.save-status');
    element.textContent = text || '';
    element.className = 'save-status' + (kind ? ' is-' + kind : '');
    clearTimeout(element._timer);
    if (kind === 'saved') element._timer = setTimeout(function() { element.textContent = ''; element.className = 'save-status'; }, 2500);
  }
  function current(setting) {
    var source = setting.source === 'workbench' ? data.settings : data.legacySettings;
    return source[setting.key];
  }
  function read(control) {
    var setting = control.setting, input = control.input;
    if (setting.type === 'switch') return input.checked;
    if (setting.type === 'number' || setting.number) return Number(input.value);
    return input.value;
  }
  function write(control) {
    var value = current(control.setting), input = control.input;
    if (control.setting.type === 'switch') input.checked = !!value;
    else if (control.setting.type === 'select') {
      if (!Array.from(input.options).some(function(option) { return option.value === String(value); })) {
        input.appendChild(n('option', { value: String(value), text: String(value) + (control.setting.number ? C.t('ui_common_minutes') : '') }));
      }
      input.value = String(value);
    } else input.value = value == null ? '' : value;
  }
  function validate(control, value) {
    var setting = control.setting;
    if (setting.type !== 'number') return '';
    if (!Number.isInteger(value) || value < setting.min || value > setting.max) return C.t('o_enter_whole_number') + setting.min + C.t('o_to_number') + setting.max + C.t('o_whole_number_dot');
    if (setting.key === 'awakeTarget' && value >= data.settings.awakeLimit) return C.t('o_must_be_fewer') + data.settings.awakeLimit + ').';
    return '';
  }
  async function save(control) {
    var setting = control.setting, value = read(control);
    var problem = validate(control, value);
    if (problem) { status(control.section, problem, 'error'); return; }
    if (value === current(setting)) return;
    if (setting.key === 'gsSyncSettings' && value) {
      var accepted = await C.confirm({ title: C.t('o_sync_confirm'), text: C.t('o_sync_confirm_text'), accept: C.t('o_turn_on_sync') });
      if (!accepted) { write(control); return; }
    }
    status(control.section, C.t('o_saving'));
    try {
      var patch = {}; patch[setting.key] = value;
      // Lowering the limit below the keep-awake number moves that number down with it.
      if (setting.key === 'awakeLimit' && value <= data.settings.awakeTarget) patch.awakeTarget = Math.max(1, Math.floor(value * 0.8));
      if (setting.source === 'workbench') data.settings = await C.request('settings.update', { settings: patch });
      else data.legacySettings = await C.request('legacy.update', { settings: patch });
      if (setting.key === 'theme') C.theme(value);
      status(control.section, patch.awakeTarget !== undefined && setting.key === 'awakeLimit' ? C.t('o_saved_keeping_target', patch.awakeTarget) : C.t('ui_common_saved'), 'saved');
      controls.forEach(function(other) { if (other !== control && document.activeElement !== other.input) write(other); });
      applyDependencies();
    } catch (error) {
      status(control.section, error.message || String(error), 'error');
      write(control);
    }
  }
  function applyDependencies() {
    controls.forEach(function(control) {
      var off = control.setting.when && !control.setting.when(values());
      control.row.classList.toggle('is-disabled', !!off || control.locked);
      control.input.disabled = !!off || control.locked;
    });
    if (enforce) enforce.disabled = !data.settings.countEnabled || info.incognito;
  }
  function settingRow(setting, section) {
    var id = 'setting-' + setting.key, input;
    if (setting.type === 'switch') input = n('input', { type: 'checkbox', class: 'switch', id: id, role: 'switch' });
    else if (setting.type === 'select') input = C.select(setting.options, undefined, { id: id });
    else if (setting.type === 'textarea') input = n('textarea', { id: id, rows: '6', spellcheck: 'false' });
    else input = n('input', { type: 'number', id: id, min: String(setting.min), max: String(setting.max), step: '1' });
    var help = setting.help || '';
    var privateOnly = info.incognito && (setting.source === 'workbench' || ['gsSyncSettings', 'gsAddContextMenu'].includes(setting.key));
    var locked = managed(setting) || privateOnly;
    if (managed(setting)) help = C.t('o_managed');
    else if (privateOnly) help = C.t('o_private_only');
    var text = n('div', { class: 'setting-text' }, [n('label', { for: id, text: setting.label }), help ? n('small', { text: help }) : null]);
    var row = n('div', { class: 'setting' + (setting.type === 'textarea' ? ' stacked' : '') + (setting.type === 'switch' ? ' is-switch' : '') }, [text, input]);
    var control = { setting: setting, input: input, row: row, section: section, locked: locked };
    write(control);
    var event = setting.type === 'textarea' || setting.type === 'number' ? 'change' : 'input';
    input.addEventListener(event, function() { save(control); });
    if (setting.type === 'number') input.addEventListener('keydown', function(keyEvent) { if (keyEvent.key === 'Enter') { keyEvent.preventDefault(); save(control); } });
    controls.push(control);
    return row;
  }
  function whitelistTest(section) {
    var output = n('div', { class: 'form-note', role: 'status' });
    var test = C.button(C.t('o_whitelist_test'), async function() {
      try {
        var list = section.querySelector('textarea').value;
        var matches = (await C.request('legacy.whitelist.test', { whitelist: list })).tabs;
        output.replaceChildren(n('p', { class: 'muted', text: matches.length ? matches.length + C.t('o_whitelist_match_count') + (matches.length === 1 ? C.t('o_whitelist_tab_matches') : C.t('o_whitelist_tabs_match')) + C.t('o_whitelist_list_suffix') : C.t('o_whitelist_no_matches') }));
        if (matches.length) output.appendChild(n('ul', { class: 'record-tabs' }, matches.map(function(row) { return n('li', { text: (row.title || C.t('ui_common_untitled_tab')) + ' — ' + (row.originalUrl || row.url) }); })));
      } catch (error) { output.replaceChildren(n('p', { class: 'error-text', text: error.message })); }
    }, { class: 'small' });
    section.append(n('div', { class: 'button-row form-note' }, [test]), output);
  }
  function enforceButton(section) {
    var output = n('p', { class: 'form-note muted', role: 'status' });
    var apply = C.button(C.t('o_apply_limit'), async function() {
      apply.disabled = true;
      try { output.textContent = C.resultText(await C.request('counts.enforce'), C.t('ui_common_done')); }
      catch (error) { output.textContent = error.message; }
      finally { apply.disabled = false; }
    }, { class: 'small' });
    section.append(n('div', { class: 'button-row form-note' }, [apply]), output);
    enforce = apply;
  }
  function build() {
    var content = document.getElementById('settings-content');
    var nav = document.getElementById('settings-navigation');
    content.replaceChildren(); nav.replaceChildren(); controls = [];
    SECTIONS.forEach(function(definition) {
      var section = n('section', { class: 'settings-section', id: definition.id, 'aria-labelledby': definition.id + '-title' });
      section.append(n('div', { class: 'record-heading' }, [n('h2', { id: definition.id + '-title', text: definition.title }), n('span', { class: 'save-status', role: 'status', 'aria-live': 'polite' })]));
      if (definition.text) section.appendChild(n('p', { text: definition.text }));
      definition.settings.forEach(function(setting) { section.appendChild(settingRow(setting, section)); });
      if (definition.extra) definition.extra(section);
      content.appendChild(section);
      var link = n('a', { class: 'nav-link', href: '#' + definition.id, text: definition.title });
      nav.appendChild(link);
    });
    applyDependencies();
    built = true;
    // Highlight the section being read in the sidebar.
    var links = Array.from(nav.children);
    var observer = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (!entry.isIntersecting) return;
        links.forEach(function(link) { if (link.getAttribute('href') === '#' + entry.target.id) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current'); });
      });
    }, { rootMargin: '-80px 0px -60% 0px' });
    content.querySelectorAll('.settings-section').forEach(function(section) { observer.observe(section); });
    requestAnimationFrame(function() {
      var target = location.hash && document.getElementById(location.hash.slice(1));
      if (target) target.scrollIntoView({ block: 'start' });
    });
  }
  async function refresh() {
    if (loading) return;
    loading = true;
    try {
      var response = await Promise.all([C.request('view.get'), C.request('legacy.settings.get')]);
      data = response[0]; info = response[1]; data.legacySettings = info.settings;
      C.theme(data.settings.theme);
      if (!built) build();
      else controls.forEach(function(control) { if (document.activeElement !== control.input) write(control); });
      applyDependencies();
      if (info.incognito) C.notice(document.getElementById('settings-notice'), C.t('o_private_notice'));
    } catch (error) {
      C.notice(document.getElementById('settings-notice'), error.message || String(error), 'error');
      if (!built) document.getElementById('settings-content').replaceChildren(n('div', { class: 'empty-state' }, [n('h2', { text: C.t('o_load_settings_failed') }), n('p', { text: C.t('o_reload_no_changes_settings') })]));
    } finally {
      loading = false;
      document.getElementById('settings-content').setAttribute('aria-busy', 'false');
    }
  }
  if (new URL(location.href).searchParams.has('firstTime')) {
    document.getElementById('settings-title').textContent = C.t('o_welcome_title');
    C.notice(document.getElementById('settings-notice'), C.t('o_welcome_text'), 'success');
  }
  C.subscribe(refresh);
  window.addEventListener('focus', refresh);
  refresh();
})();
