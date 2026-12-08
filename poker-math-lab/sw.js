/* Poker Math Lab — Service Worker Kill Switch (V2.1)
 * 旧版 PWA 的 sw.js 会缓存全部页面资源。本文件替换旧 SW：
 * 安装后立即跳过等待，激活时清空所有 Cache Storage、注销自身，
 * 并通知所有已打开页面重新从网络加载。此后站点为纯静态、无 SW。 */
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    try { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); } catch (_) {}
    try { await self.registration.unregister(); } catch (_) {}
    try {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of clients) { try { c.navigate(c.url); } catch (_) {} }
    } catch (_) {}
  })());
});
self.addEventListener('fetch', () => { /* 不拦截：全部请求直通网络 */ });
