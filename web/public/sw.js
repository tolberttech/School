// The build fills in the file list. School records are never stored here: /api is left alone.
const ASSETS = [/*__ASSETS__*/];
const CACHE = "rollbook-/*__VERSION__*/";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/", ...ASSETS])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    // Try the network briefly, then open the saved app rather than leave someone on a blank page.
    const slow = new Promise((_, no) => setTimeout(no, 4000));
    e.respondWith(Promise.race([fetch(e.request), slow]).catch(async () => (await caches.match("/")) || fetch(e.request)));
  } else {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
  }
});
