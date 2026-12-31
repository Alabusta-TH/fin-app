/* /fin-app/next/ เลิกใช้แล้ว (แอปย้ายไปราก /fin-app/) · service worker ตัวนี้ถอดตัวเองออก
 * ลบเฉพาะแคช fin-next* ของตัวเอง (แคชของแอปที่ราก fin-v2 / fin-sdk / fin-fonts ไม่แตะ) */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('fin-next') === 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.registration.unregister(); }));
});
