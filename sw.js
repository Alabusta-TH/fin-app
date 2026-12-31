/* Service worker ของแอป (/fin-app/): เก็บไฟล์แอปและชุดโปรแกรม Firebase ไว้ในเครื่องให้เปิดได้ตอนออฟไลน์
 * ข้อมูลการเงินไม่ผ่านที่นี่ — Firestore เก็บในเครื่องเอง (IndexedDB) · ไม่ยุ่งกับ googleapis / firebaseapp */
var VERSION = 'fin-v2';
var SDK = 'fin-sdk';
var FONTS = 'fin-fonts';
var SHELL = ['./', 'index.html', 'store.js', 'core.js', 'firebase-config.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    // ลบแคชของแอปเดิมที่เคยอยู่ราก (fin-shell*) ของแอปใหม่ตอนอยู่ที่ /next/ (fin-next*) และเวอร์ชันก่อนของตัวเอง · ไม่แตะ fin-old* ของ old/
    return Promise.all(keys.filter(function (k) { return k.indexOf('fin-shell') === 0 || k.indexOf('fin-next') === 0 || (k.indexOf('fin-v') === 0 && k !== VERSION); })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function cacheFirst(name, req) {
  return caches.open(name).then(function (c) {
    return c.match(req).then(function (hit) {
      var net = fetch(req).then(function (r) { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; }).catch(function () { return hit; });
      return hit || net;
    });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.hostname === 'www.gstatic.com' && url.pathname.indexOf('/firebasejs/') === 0) { e.respondWith(cacheFirst(SDK, req)); return; }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') { e.respondWith(cacheFirst(FONTS, req)); return; }
  if (url.origin !== self.location.origin) return;
  var base = self.registration.scope.replace(self.location.origin, '');
  if (url.pathname.indexOf(base) !== 0) return;
  if (url.pathname.indexOf(base + 'old/') === 0 || url.pathname.indexOf(base + 'next/') === 0) return;   // แอปเดิม (old/) และหน้าเด้ง (next/) ไม่ยุ่ง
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
