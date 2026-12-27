import { lazy, Suspense, useCallback, useEffect } from 'react';
import { TimetableCategory } from '../core/timetableEvent';
import { PrefKey } from '../data/storage';
import { NewPassword } from '../features/onboarding/NewPassword';
import { ProgrammePicker } from '../features/onboarding/ProgrammePicker';
import { SignIn } from '../features/onboarding/SignIn';
import { useServices } from '../state/hooks';
import { useRoot } from '../state/root';
import { LoadingScreen } from '../ui/LoadingScreen';

/**
 * Account setup is a new student's one visit, but its stepper, card fields and camera are a
 * large part of the app's code. On the web it's a file of its own, so opening the timetable
 * doesn't wait for it.
 */
const loadAccountSetup = () => import('../features/onboarding/AccountSetup');
const AccountSetup = lazy(() => loadAccountSetup().then((m) => ({ default: m.AccountSetup })));

/**
 * Everything before the timetable: sign in, the new password a reset link asks for, the
 * student number, and which programme.
 */
export default function LoginRoute() {
  const { prefs } = useServices();
  const { flow, user, notice, signedIn, signOut, passwordResetDone } = useRoot();
  const onSaved = useCallback((number: string) => prefs.set(PrefKey.studentID, number), [prefs]);
  const onSelect = useCallback((category: TimetableCategory) => prefs.setJSON(PrefKey.selectedProgramme, category), [prefs]);

  // Fetched while they sign in, so it's there when they have.
  useEffect(() => {
    if (flow === 'signIn') void loadAccountSetup().catch(() => undefined);
  }, [flow]);

  switch (flow) {
    case 'signIn':
      return <SignIn onSignedIn={signedIn} notice={notice} />;
    case 'newPassword':
      return <NewPassword address={user?.address ?? ''} onDone={passwordResetDone} />;
    case 'studentID':
      return (
        <Suspense fallback={<LoadingScreen />}>
          <AccountSetup key={user?.id} onSaved={onSaved} onSignOut={signOut} />
        </Suspense>
      );
    case 'programmePicker':
      return <ProgrammePicker onSelect={onSelect} onSignOut={signOut} />;
    case 'shell':
      return null;
  }
}
