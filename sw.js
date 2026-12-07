// 악보 자동 넘김 — 오프라인용 서비스 워커
// 한 번 접속하면 앱(이 파일들 + pdf.js + 글꼴 + 회원 서버 라이브러리)을 브라우저에 저장해 두고, 인터넷이 없어도 열리게 한다.
// 앱을 고치면 VERSION만 올리면 된다.
const VERSION = 'scoreflip-v37';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
const LIBS = [
  ...['kick', 'snare', 'hihat', 'hhopen', 'hhpedal', 'crash', 'ride', 'tom1', 'tom2', 'floor'].map(k => './sounds/' + k + '.wav'),   // 가상 드럼 음원
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js',
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(CORE);
    await Promise.allSettled(LIBS.map(u => c.add(u))); // 라이브러리는 실패해도 설치는 진행
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

const cacheFirst = async req => {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') (await caches.open(VERSION)).put(req, res.clone());
  return res;
};
const networkFirst = async req => {
  try {
    const res = await fetch(req);
    if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
    return res;
  } catch (e) {
    return (await caches.match(req)) || (await caches.match('./index.html')) || Response.error();
  }
};

// 채팅 알림(웹 푸시): 사이트를 닫아 둬도 서버가 보낸 알림을 받아 띄운다
//   컴퓨터 = 바탕화면 오른쪽 아래, 휴대폰 = 상단 알림·잠금화면 (모양은 운영체제가 그림)
//   사이트를 지금 보고 있으면 운영체제 알림 대신 화면 안 작은 창(카톡식)으로
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: '새 메시지', body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const front = cs.find(c => c.visibilityState === 'visible' && c.focused);
    if (front && !d.force) { front.postMessage({ type: 'push', ...d }); return; }   // force = 알림 시험(보고 있어도 운영체제 알림으로)
    await self.registration.showNotification(d.title || '악보 자동 넘김', {
      body: d.body || '', tag: d.tag || 'chat', renotify: true,
      icon: './icon-192.png', badge: './icon-192.png', data: { room: d.room || '' },
    });
  })());
});
// 알림을 누르면: 열려 있는 사이트 창을 앞으로 + 그 채팅방 / 없으면 새로 열기
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const room = (e.notification.data && e.notification.data.room) || '';
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of cs) {
      if (new URL(c.url).origin === location.origin) { try { await c.focus(); } catch (x) {} c.postMessage({ type: 'open', room }); return; }
    }
    await self.clients.openWindow('./?room=' + encodeURIComponent(room));
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 앱 자체: 인터넷이 되면 새 버전, 안 되면 저장해 둔 것
  if (url.origin === location.origin) { e.respondWith(networkFirst(req)); return; }
  // pdf.js·글꼴·회원 서버 라이브러리: 저장해 둔 것 먼저
  if (/^(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(url.hostname)) { e.respondWith(cacheFirst(req)); return; }
  // 회원 서버에 올린 악보·음원 파일: 한 번 받은 건 오프라인에서도 열리게
  if (url.pathname.includes('/storage/v1/object/public/')) { e.respondWith(cacheFirst(req)); return; }
  // 그 밖(회원 서버 로그인·기록, 유튜브 등)은 그냥 인터넷으로
});
