// Retire the existing worker when a browser checks the old script for an update.
self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        await Promise.allSettled([
          self.registration.pushManager
            .getSubscription()
            .then((subscription) => subscription?.unsubscribe()),
          self.registration
            .getNotifications()
            .then((notifications) =>
              notifications.forEach((item) => item.close()),
            ),
        ]);
      } finally {
        await self.registration.unregister();
      }
    })(),
  );
});
