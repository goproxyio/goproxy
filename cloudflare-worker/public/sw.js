// Retire the old Gatsby offline shell for returning visitors.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key.startsWith('gatsby-plugin-offline-')).map(key => caches.delete(key)));
  await self.registration.unregister();
})()));
