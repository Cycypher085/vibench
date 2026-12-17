// Theme for the landing drafts: <html data-theme="light|dark">. Follows the system until the
// visitor presses the toggle; ?theme=dark|light in the URL forces one (for screenshots).
(function () {
  var forced = new URLSearchParams(location.search).get('theme');
  var media = window.matchMedia('(prefers-color-scheme: dark)');
  function apply(theme) {
    document.documentElement.dataset.theme = theme;
  }
  apply(forced === 'dark' || forced === 'light' ? forced : media.matches ? 'dark' : 'light');
  if (!forced)
    media.addEventListener('change', function (e) {
      apply(e.matches ? 'dark' : 'light');
    });
  window.vbToggleTheme = function () {
    apply(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  };
})();
