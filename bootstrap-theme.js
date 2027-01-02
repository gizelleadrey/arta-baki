
(function () {
  try {
    var mode = null;
    try { mode = window.localStorage.getItem('artabaki_theme_mode'); } catch (e) {}
    if (mode !== 'light' && mode !== 'dark' && mode !== 'system') mode = 'light';
    var resolved = mode === 'system'
      ? ((window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light')
      : mode;
    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.setAttribute('data-theme-mode', mode);
    var mc = document.getElementById('meta-theme-color');
    if (mc) mc.setAttribute('content', resolved === 'dark' ? '#17151C' : '#702D43');
    try {
      if (window.localStorage.getItem('artabaki_hide_amounts') === '1') {
        document.documentElement.setAttribute('data-hide-amounts', '1');
      }
    } catch (e) {}
  } catch (err) {}
})();

