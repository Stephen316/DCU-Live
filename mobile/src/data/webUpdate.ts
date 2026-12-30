import { AppState, Platform } from 'react-native';

/**
 * Keeps the web build current once it's on the Home Screen. iOS resumes a Home Screen app
 * rather than reloading it, and it has no reload button, so a student could run last week's
 * build for days. Each export names its code file after its contents
 * (`_expo/static/js/web/entry-<hash>.js`), so a different name in the live page means a new
 * build is up.
 */
export const WebUpdate = {
  /** Metro emits separate runtime and shared scripts. Either can change independently. */
  startupFiles(html: string): string[] {
    if (!WebUpdate.entryScript(html)) return [];
    return [...new Set(Array.from(html.matchAll(
      /(?:src|href)="[^"]*?(_expo\/static\/(?:js\/web\/(?:entry|__common|__expo-metro-runtime)-[0-9a-f]+\.js|css\/[^"/]+\.css))"/g,
    ), match => match[1]))];
  },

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
 * Not while they're typing: a half-written deadline is worth more than a minute's lag.
 */
export function startWebUpdateChecks(): () => void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return () => undefined;
  const running = WebUpdate.startupFiles(document.documentElement.innerHTML).join() || null;
  if (running === null) return () => undefined;

  const typing = () => document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA';
  const check = async () => {
    if (typing()) return;
    try {
      const root = webAppRoot();
      const response = await fetch(root, { cache: 'no-store' });
      if (!response.ok) return;
      const page = response.clone();
      const files = WebUpdate.startupFiles(await response.text());
      const live = files.join() || null;
      if (!WebUpdate.shouldReload(running, live, sessionStorage.getItem(TRIED_KEY))) return;
      // Its code downloaded first, while this build carries on, so the reload starts it from
      // the offline copy (public/sw.js keeps what it fetches) instead of a blank screen
      // waiting on the download. A failed download leaves this build running for next time.
      await Promise.all(files.map(async file => {
        const response = await fetch(new URL(file, root).href);
        if (!response.ok) throw new Error('Missing startup file');
        await response.blob();
      }));
      // They may have started typing while it downloaded.
      if (typing()) return;
      // The offline copy opens before the network, so the reload needs the new page in it.
      if ('caches' in window && (await caches.has(OFFLINE_CACHE))) await (await caches.open(OFFLINE_CACHE)).put(root, page);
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
  return () => subscription.remove();
}
