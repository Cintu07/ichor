// runs before the first paint so the paper never flashes the wrong colour.
(function () {
  var p = 'day'; try { p = JSON.parse(localStorage.ichorLook2 || '{}').paper || p; } catch (e) { /* storage blocked */ }
  document.documentElement.dataset.paper = p === 'auto' ? (matchMedia('(prefers-color-scheme:dark)').matches ? 'night' : 'day') : p;
})();
