/**
 * The web build schedules no alerts on the device — the server pushes them (`webPush.ts`), or
 * the Mac app fires them (`macShell.ts`) — so it leaves `expo-notifications` out of the bundle.
 */
export { MemoryAlertScheduler as ExpoAlertScheduler } from './alerts';

export function listenForAlertTaps(_open: (eventID: string) => void): () => void {
  return () => undefined;
}
