import { AppState, Platform } from 'react-native';
import { parseAuthLink } from './authLink';

/**
 * Keeps the web build current once it's on the Home Screen. iOS resumes a Home Screen app
 * rather than reloading it, and it has no reload button, so a student could run last week's
 * build for days. Each export names its code file after its contents
 * (`_expo/static/js/web/entry-<hash>.js`), so a different name in the live page means a new
 * build is up.
 */
export const WebUpdate = {
  /** The built code file a page loads. Null in development, where nothing is built. */
  entryScript(html: string): string | null {
    return /_expo\/static\/js\/web\/entry-[0-9a-f]+\.js/.exec(html)?.[0] ?? null;
  },

  /**
   * Reload when the live page names a different build — unless this page already reloaded
   * for that one and still came back old (a cache that hasn't caught up), which would loop.
   */
  shouldReload(running: string | null, live: string | null, alreadyTried: string | null): boolean {
    return running !== null && live !== null && live !== running && live !== alreadyTried;
  },
};

const TRIED_KEY = 'webUpdate:tried';
/** The offline copy's cache, as public/sw.js names it. */
const OFFLINE_CACHE = 'dcu-timetable-app';

/** The app's root, where the manifest is, as a URL ending in "/": the router moves the address off it. */
export function webAppRoot(): string {
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href;
  return manifest ? new URL('.', manifest).href : location.origin + '/';
}

/**
 * Checks at launch and each time the app comes back to the front — the moment a student has
 * just opened it, before they're part-way through anything — and reloads onto a newer build.
 * Once the student interacts, stage updates for the next launch. A blurred input,
 * a selected date or an open confirmation can all represent unfinished work.
 */
export function startWebUpdateChecks(): () => void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return () => undefined;
  const running = WebUpdate.entryScript(document.documentElement.innerHTML);
  if (running === null) return () => undefined;

  // The account flow consumes a recovery link only once, even before typing.
  let interacted = parseAuthLink(location.href) !== null;
  const protect = () => { interacted = true; };
  const events = ['pointerdown', 'keydown', 'click', 'input', 'change', 'compositionstart'];
  for (const event of events) document.addEventListener(event, protect, true);
  const check = async () => {
    try {
      const root = webAppRoot();
      const response = await fetch(root, { cache: 'no-store' });
      if (!response.ok) return;
      const page = response.clone();
      const live = WebUpdate.entryScript(await response.text());
      if (!WebUpdate.shouldReload(running, live, sessionStorage.getItem(TRIED_KEY))) return;
      // Its code downloaded first, while this build carries on, so the reload starts it from
      // the offline copy (public/sw.js keeps what it fetches) instead of a blank screen
      // waiting on the download. A failed download leaves this build running for next time.
      const code = await fetch(new URL(live!, root).href);
      if (!code.ok) return;
      await code.blob();
      // The offline copy opens before the network, so the reload needs the new page in it.
      if ('caches' in window && (await caches.has(OFFLINE_CACHE))) await (await caches.open(OFFLINE_CACHE)).put(root, page);
      // Check after the last await, including the cache write.
      if (interacted || document.hidden || document.activeElement?.matches('input, textarea, [contenteditable]')) return;
      sessionStorage.setItem(TRIED_KEY, live!);
      // The root, not a reload: Pages has only the one page, and a reload at /app/class/…
      // would get its 404. The app opens on today, as it does coming back anyway.
      location.replace(root);
    } catch {
      // Offline, or storage refused: try again next time it's opened.
    }
  };

  void check();
  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') void check();
  });
  return () => {
    protect();
    for (const event of events) document.removeEventListener(event, protect, true);
    subscription.remove();
  };
}
