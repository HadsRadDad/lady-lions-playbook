const APP_CACHE = "lady-lions-app-v1";
const VIDEO_CACHE = "lady-lions-videos-v1";

const CORE_ASSETS = ["./", "./index.html"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(CORE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== APP_CACHE && key !== VIDEO_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});


async function serveCachedVideo(request) {
  const cache = await caches.open(VIDEO_CACHE);
  const urlWithoutSearch = request.url.split("?")[0];
  let cachedResponse =
    (await cache.match(request, { ignoreSearch: true })) ||
    (await cache.match(urlWithoutSearch));

  if (!cachedResponse) {
    try {
      const networkResponse = await fetch(request);
      if (networkResponse && networkResponse.status === 200) {
        await cache.put(urlWithoutSearch, networkResponse.clone());
      }
      return networkResponse;
    } catch (err) {
      return new Response("Offline video not cached yet.", { status: 503 });
    }
  }

  const rangeHeader = request.headers.get("range");
  if (!rangeHeader) {
    return cachedResponse;
  }

  const arrayBuffer = await cachedResponse.arrayBuffer();
  const totalBytes = arrayBuffer.byteLength;
  const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);

  if (!match) {
    return cachedResponse;
  }

  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : totalBytes - 1;
  const chunk = arrayBuffer.slice(start, end + 1);

  return new Response(chunk, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Range": `bytes ${start}-${end}/${totalBytes}`,
      "Accept-Ranges": "bytes",
      "Content-Length": String(chunk.byteLength),
      "Content-Type": "video/mp4",
    },
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);


  if (url.pathname.toLowerCase().endsWith(".mp4")) {
    event.respondWith(serveCachedVideo(request));
    return;
  }

  // Network-first with offline cache fallback for HTML/app shell
  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const copy = networkResponse.clone();
          caches.open(APP_CACHE).then((cache) => cache.put(request, copy));
        }
        return networkResponse;
      })
      .catch(() =>
        caches.match(request).then((cached) => cached || caches.match("./index.html"))
      )
  );
});
