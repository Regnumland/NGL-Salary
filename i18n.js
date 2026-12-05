// NGL-Salary — мови інтерфейсу. Тексти в app.js написані українською й проходять через T().
// Переклади лежать у i18n/*.js (генеруються з i18n/strings.py).
(function () {
  'use strict';
  var KEY = 'ngl-salary:lang';
  var LANGS = [
    { id: 'uk', name: 'Українська' },
    { id: 'en', name: 'English' },
    { id: 'ru', name: 'Русский' },
    { id: 'pl', name: 'Polski' },
    { id: 'et', name: 'Eesti' }
  ];
  var ids = LANGS.map(function (l) { return l.id; });
  function detect() {
    try { var s = localStorage.getItem(KEY); if (ids.indexOf(s) >= 0) return s; } catch (e) { /* */ }
    var nav = (navigator.languages || [navigator.language || 'uk']);
    for (var i = 0; i < nav.length; i++) { var c = String(nav[i]).slice(0, 2).toLowerCase(); if (ids.indexOf(c) >= 0) return c; }
    return 'uk';
  }
  var lang = detect();
  document.documentElement.lang = lang;
  function t(s) {
    var d = (window.NGL_I18N || {})[lang];
    var out = (d && Object.prototype.hasOwnProperty.call(d, s)) ? d[s] : s;
    var args = arguments;
    return args.length > 1 ? out.replace(/\{(\d)\}/g, function (m, n) { var v = args[+n + 1]; return v === undefined ? m : String(v); }) : out;
  }
  window.NGLi18n = {
    LANGS: LANGS,
    lang: lang,
    t: t,
    // Зміна мови: зберігаємо й перезавантажуємо — так перекладаються навіть назви місяців і меню.
    set: function (l) {
      if (ids.indexOf(l) < 0 || l === lang) return;
      try { localStorage.setItem(KEY, l); } catch (e) { /* */ }
      location.reload();
    }
  };
})();
