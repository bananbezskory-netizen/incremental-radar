/* Strona otwiera się także bez internetu (z ostatnio pobranymi danymi) i odbiera powiadomienia. */
"use strict";
const SHELL = "ir-strona-v2", HOME = self.registration.scope;
const FILES = ["./", "icons/icon-192.png", "icons/badge.png", "icons/apple-touch-icon.png", ...["anybody-latin-wdth-normal", "anybody-latin-ext-wdth-normal", "instrument-sans-latin-wght-normal", "instrument-sans-latin-ext-wght-normal"].map(name => `fonts/${name}.woff2`)];
const KEEP = new Set(FILES.slice(1).map(file => new URL(file, HOME).href));

self.addEventListener("install", event => event.waitUntil(caches.open(SHELL).then(cache => Promise.allSettled(FILES.map(file => cache.add(new Request(new URL(file, HOME), { cache: "no-cache" }))))).then(() => self.skipWaiting())));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith("ir-") && name !== SHELL).map(name => caches.delete(name)))).then(() => self.clients.claim())));

async function page() {
  const cache = await caches.open(SHELL), abort = new AbortController(), timer = setTimeout(() => abort.abort(), 5000);
  try {
    const response = await fetch(HOME, { cache: "no-cache", signal: abort.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await cache.put(HOME, response.clone());
    return response;
  } catch (error) {
    const saved = await cache.match(HOME);
    if (saved) return saved;
    throw error;
  } finally { clearTimeout(timer); }
}
self.addEventListener("fetch", event => {
  const url = event.request.url.split(/[?#]/)[0];
  if (event.request.method !== "GET") return;
  if (event.request.mode === "navigate" && url === HOME) event.respondWith(page());
  else if (KEEP.has(url)) event.respondWith(caches.match(url).then(saved => saved || fetch(event.request)));
});

self.addEventListener("push", event => {
  let note = {};
  try { note = event.data.json(); } catch { note = { body: event.data?.text() || "" }; }
  event.waitUntil(self.registration.showNotification(note.title || "Incremental Radar", { body: note.body || "", icon: "icons/icon-192.png", badge: "icons/badge.png", lang: "pl", data: { game: note.game || 0, url: note.url || "" }, ...(note.tag ? { tag: note.tag, renotify: true } : {}) }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const { game, url } = event.notification.data || {}, go = game ? `g=${game}` : "alerty";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async windows => {
    const open = windows.find(item => item.url.startsWith(HOME));
    if (open && (game || !url)) { await open.focus().catch(() => {}); open.postMessage({ go }); return; }
    return self.clients.openWindow(game || !url ? `${HOME}#${go}` : url);
  }));
});
