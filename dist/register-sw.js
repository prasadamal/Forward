// Registers the offline helper (sw.js). Kept in its own file so the page needs no inline script.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/adukku/sw.js', { scope: '/adukku/' }).catch(function () {});
  });
}
