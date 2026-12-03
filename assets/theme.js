// Runs before the page draws so it doesn't flash the wrong theme.
// Follows the visitor's system setting until they pick one with the button.
(function () {
  var root = document.documentElement;
  var system = matchMedia('(prefers-color-scheme: dark)');
  var saved = null;
  try { saved = localStorage.getItem('theme'); } catch (e) {}
  if (saved !== 'dark' && saved !== 'light') saved = null;

  function apply() {
    var dark = saved ? saved === 'dark' : system.matches;
    root.dataset.theme = dark ? 'dark' : 'light';
    var button = document.getElementById('theme');
    if (button) {
      button.hidden = false;
      button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
      button.title = button.getAttribute('aria-label');
    }
  }
  apply();
  system.addEventListener('change', apply);
  addEventListener('storage', function (e) {
    if (e.key === 'theme') { saved = e.newValue; apply(); }
  });
  document.addEventListener('DOMContentLoaded', function () {
    apply();
    var button = document.getElementById('theme');
    if (button) button.addEventListener('click', function () {
      saved = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('theme', saved); } catch (e) {}
      apply();
    });
  });
})();
