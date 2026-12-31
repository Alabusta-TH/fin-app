/* Service worker: เก็บไฟล์แอปไว้ในเครื่องให้เปิดได้ตอนออฟไลน์
 * ไม่ยุ่งกับคำขอไป script.google.com (ข้อมูลการเงินไม่ถูกเก็บใน cache นี้) */
// แอปเดิม ย้ายมาอยู่ /fin-app/old/ ในวันเปลี่ยนระบบ · แคชใช้ชื่อ fin-old* จะได้ไม่ลบแคชของแอปใหม่
var VERSION = 'fin-old-v1';
var FONTS = 'fin-old-fonts';
var SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('fin-old') === 0 && k !== VERSION && k !== FONTS; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  // ฟอนต์ Google: เก็บไว้ใช้ตอนออฟไลน์
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONTS).then(function (c) {
      return c.match(req).then(function (hit) {
        var net = fetch(req).then(function (r) { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; }).catch(function () { return hit; });
        return hit || net;
      });
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // ไฟล์ของแอป: ใช้จากเน็ตก่อน (ได้เวอร์ชันใหม่) ถ้าออฟไลน์ใช้ที่เก็บไว้
  e.respondWith(fetch(req).then(function (r) {
    if (r && r.ok) { var copy = r.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
    return r;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) {
      return hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error());
    });
  }));
});
