/* global workbenchClient, legacyUi */
(function() {
  'use strict';
  var C = workbenchClient;
  legacyUi.start(async function() {
    var notice = await workbenchClient.request('legacy.notice.get');
    var element = document.getElementById('gsNotice');
    if (!notice) { element.textContent = C.t('x_no_notices'); return; }
    legacyUi.appendNotice(element, notice.text);
    await workbenchClient.request('legacy.notice.dismiss', { version: notice.version });
  });
})();
