(() => {
  if (location.pathname.startsWith('/admin')) return;
  const payload = JSON.stringify({
    page: location.pathname,
    referrer: document.referrer ? new URL(document.referrer).origin : ''
  });
  if (navigator.sendBeacon) {
    navigator.sendBeacon('/api/track', new Blob([payload], { type: 'application/json' }));
  } else {
    fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true, credentials: 'same-origin' }).catch(() => {});
  }
})();
