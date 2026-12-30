// The web build's offline copy. iOS gives a Home Screen app no copy of its own, so once it
// has been dropped from memory, opening it offline shows Safari's error page. This keeps the
// page, the code and the assets it names, so the app opens — and the timetable it saved, in
// localStorage, shows — with no connection.
//
// The page comes from the copy, so opening the app never waits on a weak campus signal, nor on
// downloading a new build. The network's page is fetched behind it and saved for next time,
// and the update check (src/data/webUpdate.ts) moves the open app onto a new build once its
// code has arrived.
// The code and assets are named after their contents (entry-<hash>.js), so a saved copy of
// one never goes stale and is only replaced when a build names a different file.
//
// It also shows the notifications the server pushes (supabase/functions/send-pushes), at the
// end of this file.
//
// Copied as-is into the export by Expo (public/), and registered by src/data/webOffline.ts.

const CACHE = 'dcu-timetable-app';
const ROOT = new URL(self.registration.scope);
const PAGE = ROOT.href;
const BUILT = /^(_expo\/static\/|assets\/)/;
/**
 * Pages that aren't the app: the sign-up confirmation (vercel.json serves verify.html at
 * /signup). Left to the network, since the saved app page has no route for them.
 */
const NOT_THE_APP = /^(signup\/?|verify\.html)(\?|$)/;

/** Expo can split startup across Metro's runtime, shared code and the entry script. */
async function filesFor(pageText, cache) {
  const paths = new Set(Array.from(
    pageText.matchAll(/(?:src|href)="[^"]*?(_expo\/static\/(?:js\/web|css)\/[^"/]+\.(?:js|css))"/g),
    match => match[1],
  ));
  if (![...paths].some(path => /\/entry-[0-9a-f]+\.js$/.test(path))) return null;

  // Discover lazy chunks and assets in every startup script, including shared code.
  const named = new RegExp(`"${ROOT.pathname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}((?:_expo/static/js/web/|assets/)[^"]+)"`, 'g');
  const scripts = [...paths].filter(path => path.endsWith('.js'));
  await Promise.all(scripts.map(async path => {
    const url = new URL(path, ROOT).href;
    let code = await cache.match(url);
    if (!code) {
      code = await fetchBuilt(url);
      if (!code.ok) throw new Error('Missing startup script: ' + path);
      await cache.put(url, code.clone());
    }
    for (const match of (await code.text()).matchAll(named)) paths.add(match[1]);
  }));
  return paths;
}

/**
 * A file named after its contents, from the browser's own cache when the page has just
 * loaded it — on a first visit, the code and the icon font it fetched moments ago — rather
 * than downloading it a second time.
 */
function fetchBuilt(url) {
  return fetch(url, { cache: 'force-cache' });
}

/**
 * Saves a page and what it needs, then drops the files of builds before it. The page goes in
 * last, so the copy never names a code file it doesn't have.
 */
async function save(pageResponse) {
  const cache = await caches.open(CACHE);
  const pageText = await pageResponse.clone().text();
  const files = await filesFor(pageText, cache);
  if (!files) return;
  for (const path of [...files, 'manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-192-dark.png', 'favicon.ico']) {
    const url = new URL(path, ROOT).href;
    if (await cache.match(url)) continue;
    const response = await (BUILT.test(path) ? fetchBuilt(url) : fetch(url)).catch(() => null);
    if (response?.ok) await cache.put(url, response);
    else if (BUILT.test(path)) return;
  }
  await cache.put(PAGE, pageResponse);

  // Another build's code is never asked for again. Assets are kept: most outlive a build.
  const keep = new Set([...files].map((p) => new URL(p, ROOT).href));
  for (const request of await cache.keys()) {
    if (request.url.startsWith(new URL('_expo/static/', ROOT).href) && !keep.has(request.url)) await cache.delete(request);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch(PAGE, { cache: 'no-store' })
      .then((response) => (response.ok ? save(response) : undefined))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Supabase and the DCU timetable API answer for themselves; only the app's own files are kept.
  if (request.method !== 'GET' || url.origin !== ROOT.origin || !url.href.startsWith(PAGE)) return;
  // The update check (src/data/webUpdate.ts) asks the network itself, past any copy.
  if (request.cache === 'no-store') return;
  if (NOT_THE_APP.test(url.href.slice(PAGE.length))) return;

  if (request.mode === 'navigate') {
    event.respondWith(openPage(event));
    return;
  }
  const path = url.href.slice(PAGE.length);
  if (BUILT.test(path)) {
    event.respondWith(builtFile(request));
  }
});

/**
 * The saved page, with the network's fetched behind it and saved for next time; the network's
 * own on a first visit. There is only the one page, so one under the app (/app/class/…) gets
 * it too.
 */
async function openPage(event) {
  const isPage = new URL(event.request.url).href === PAGE;
  const network = fetch(event.request);
  // Cloned here, before the page reads the body.
  event.waitUntil(network.then((response) => (response.ok && isPage ? save(response.clone()) : undefined)).catch(() => undefined));
  return (await caches.match(PAGE)) ?? network;
}

/** A file named after its contents never changes, so a saved copy is as good as a fresh one. */
async function builtFile(request) {
  const saved = await caches.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
  }
  return response;
}

// Notifications. Each push is one the student asked for (src/data/webPush.ts), worded by the
// server: { title, body, tag, path }. iOS stops delivering to a Home Screen app that receives
// a push without showing one, so even one that doesn't read shows something.

self.addEventListener('push', (event) => {
  let notice = null;
  try {
    notice = event.data ? event.data.json() : null;
  } catch {
    notice = null;
  }
  const title = typeof notice?.title === 'string' ? notice.title : 'DCU Live';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof notice?.body === 'string' ? notice.body : '',
      // The same class or deadline replaces its earlier notification rather than stacking.
      tag: typeof notice?.tag === 'string' ? notice.tag : undefined,
      icon: new URL('icon-192.png', ROOT).href,
      data: { path: typeof notice?.path === 'string' ? notice.path : '' },
    }),
  );
});

/** Opens the app at the notification's page: an open window if there is one, else a new one. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.path ?? '', ROOT).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const open = windows.find((w) => w.url.startsWith(PAGE));
      if (open) {
        await open.focus();
        if (open.url !== url && 'navigate' in open) await open.navigate(url).catch(() => undefined);
        return;
      }
      await self.clients.openWindow(url);
    }),
  );
});
