// No fetch handler or page cache: authenticated Councilo pages stay on the network.
self.addEventListener('push', event => {
  event.waitUntil(
    self.registration.showNotification('Councilo council tax reminder', {
      body: 'Open Councilo to review your selected council tax dates and updates. Check recorded payments before paying.',
      icon: '/borough-icon.svg',
      badge: '/borough-icon.svg',
      tag: 'borough-payment-reminder',
      renotify: false
    })
  );
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const destination = new URL('/', self.location.origin).href;
      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      });
      for (const client of windows)
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          return;
        }
      await self.clients.openWindow(destination);
    })()
  );
});
