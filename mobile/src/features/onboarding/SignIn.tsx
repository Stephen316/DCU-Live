import { useId, useState } from 'react';
import { Linking, StyleSheet, TextInput, View } from 'react-native';
import { DCUEmail, parseDCUEmail, parseSignInEmail } from '../../core/identity';
import { AuthError, AuthService } from '../../data/auth';
import { errorMessage } from '../../data/rest';
import { AuthenticatedUser } from '../../data/session';
import { PrefKey } from '../../data/storage';
import { useServices } from '../../state/hooks';
import { StatusMessage } from '../../ui/accessibility';
import { AppLinks } from '../../ui/links';
import { ActionRow, ListScroll, PrimaryButton, Row, Section, Segmented, Txt } from '../../ui/components';
import { Space, useTheme } from '../../ui/theme';
import { PasswordField } from './PasswordField';
import { ScreenTitle } from './ScreenTitle';

type Mode = 'signIn' | 'createAccount';

/**
 * DCU-only sign-in with an email address and password. Creating an account asks only for the
 * address and emails a link; the password is chosen on the page that link opens, and no
 * account exists until it is. Reaching that page is what proves the address is theirs, and
 * choosing the password there means nobody who merely typed their address can pick it. The
 * name then comes from the address.
 *
 * That page is a browser, which can't hand a session back, so this screen is where they
 * return and sign in with the new password — on this phone or after finishing on another device.
 */
export function SignIn({ onSignedIn, notice }: { onSignedIn: (user: AuthenticatedUser) => void; notice?: string | null }) {
  const theme = useTheme();
  const { auth, prefs } = useServices();
  const [mode, setMode] = useState<Mode>('signIn');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /** Set once the confirmation email has been sent — the form then shows only that step. */
  const [awaiting, setAwaiting] = useState<DCUEmail | null>(null);

  // Sign in also takes the few non-DCU accounts the server allows; the hint still asks a
  // student for their DCU address, since that is what nearly everyone should be typing.
  const email = mode === 'signIn' ? parseSignInEmail(address) : parseDCUEmail(address);
  const addressLooksWrong = address.length > 0 && parseDCUEmail(address) === null;
  const addressHelp = 'Use your DCU email address, ending @mail.dcu.ie or @dcu.ie';
  const emailHelpID = useId();
  const canSubmit = email !== null && !busy && (mode === 'createAccount' || password.length > 0);

  /** Shared busy/error handling so each action stays a single statement. */
  const run = (work: (auth: AuthService) => Promise<void>) => {
    if (!auth) {
      setNote(AuthError.notConfigured().message);
      return;
    }
    setBusy(true);
    setNote(null);
    work(auth)
      .catch((error) => setNote(errorMessage(error, 'Something went wrong.')))
      .finally(() => setBusy(false));
  };

  /**
   * `password` is kept when it is already known (an unconfirmed sign-in), so Continue re-tries
   * with it; after a sign-up it is empty, and they type the one they chose on the link's page.
   */
  const startConfirmation = (account: DCUEmail, message: string | null) => {
    setAwaiting(account);
    setMode('signIn');
    setNote(message);
  };

  const signInAs = async (service: AuthService, account: DCUEmail, notConfirmed: () => Promise<void>) => {
    try {
      onSignedIn(await service.signIn(account, password));
    } catch (error) {
      if (error instanceof AuthError && error.kind === 'emailNotConfirmed') {
        await notConfirmed();
        return;
      }
      // Emptied so the retry is typed fresh. Left filled, iOS wipes a secure field on the
      // first keystroke after it regains focus, and the text React holds can disagree with
      // what the field shows — so a correct second try could send something else.
      if (error instanceof AuthError && error.kind === 'invalidCredentials') setPassword('');
      throw error;
    }
  };

  const submit = () => {
    if (!email) return;
    if (mode === 'signIn') {
      run((service) =>
        signInAs(service, email, async () => {
          // The account exists but was never confirmed — send the email again and say so,
          // rather than letting a correct password look wrong.
          await service.resendConfirmation(email).catch(() => undefined);
          startConfirmation(email, "This address hasn't been confirmed yet.");
        }),
      );
    } else {
      run(async (service) => {
        await service.signUp(email);
        // A new account gets the tutorial when its timetable first opens, after the email
        // link, the student number and the programme — on this phone, where it was made.
        // (An address that already had an account is emailed a note instead and answers the
        // same way, so it is not told apart here.)
        prefs.setBool(PrefKey.tutorialDue, true);
        setPassword('');
        startConfirmation(email, null);
      });
    }
  };

  // What this screen has to say takes over from whatever the launch had to say — an email
  // link that had already expired — and nothing is said twice.
  const message = note ?? notice ?? null;
  const noteSection = message ? (
    <Section>
      <Row><Txt type="callout" color={theme.inkSecondary}>{message}</Txt></Row>
    </Section>
  ) : null;

  return (
    <ListScroll>
      <StatusMessage message={message ?? (awaiting ? `Check your email. A confirmation link was sent to ${awaiting.address}.` : '')} />
      <StatusMessage message={!awaiting && addressLooksWrong ? addressHelp : ''} />
      <ScreenTitle title="DCU Live" />
      <Section bare>
        <Txt type="subheadline" color={theme.inkSecondary} style={styles.intro}>
          {"Use your DCU email address. Your name and lab group come from it, so there's nothing else to fill in."}
        </Txt>
      </Section>

      {awaiting ? (
        <>
          {/* Confirming happens in the browser, so the app can't observe it — Continue asks again. */}
          <Section>
            <Row>
              <Txt type="headline" accessibilityRole="header">Check your email</Txt>
              <Txt color={theme.inkSecondary}>{`We've sent a link to ${awaiting.address}. Open it, choose your password and press "Create my account". Your account is only created at that point. Then come back here and enter that password.`}</Txt>
            </Row>
            <Row>
              <PasswordField
                value={password}
                onChangeText={setPassword}
                placeholder="Password"
                autoComplete="password"
                revealed={revealed}
                onToggleReveal={() => setRevealed((shown) => !shown)}
                returnKeyType="go"
              />
            </Row>
          </Section>
          {noteSection}
          <Section bare>
            <PrimaryButton
              title="Continue"
              busy={busy}
              disabled={password.length === 0}
              onPress={() =>
                run(async (service) => {
                  try {
                    onSignedIn(await service.signIn(awaiting, password));
                  } catch (error) {
                    // Until the link's page is finished there is no account, so the server calls
                    // it a wrong password: either not finished yet, or a different password.
                    if (error instanceof AuthError && (error.kind === 'invalidCredentials' || error.kind === 'emailNotConfirmed')) {
                      setPassword('');
                      setNote('That didn\'t work. If you haven\'t yet, open the link in the email, choose your password and press "Create my account". Then enter that same password here.');
                      return;
                    }
                    throw error;
                  }
                })
              }
            />
          </Section>
          <Section>
            <ActionRow
              title="Send the email again"
              disabled={busy}
              onPress={() => run(async (service) => {
                await service.resendConfirmation(awaiting);
                setNote(`Sent again to ${awaiting.address}.`);
              })}
            />
            <ActionRow title="Use a different email" disabled={busy} onPress={() => { setAwaiting(null); setNote(null); }} />
          </Section>
        </>
      ) : (
        <>
          <Section bare>
            <Segmented
              label="Sign in or create an account"
              value={mode}
              onChange={(next) => {
                setMode(next);
                setNote(null);
              }}
              options={[{ value: 'signIn', label: 'Sign in' }, { value: 'createAccount', label: 'Create account' }]}
            />
          </Section>

          <Section>
            <Row>
              <TextInput
                value={address}
                onChangeText={setAddress}
                placeholder="Email"
                placeholderTextColor={theme.inkTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                style={[styles.input, { color: theme.ink }]}
                accessibilityLabel="Email"
                aria-invalid={addressLooksWrong && email === null}
                aria-describedby={addressLooksWrong ? emailHelpID : undefined}
              />
              {addressLooksWrong ? (
                // Said as what to use, not "invalid": a Gmail address is a real one, just not a DCU one.
                <Txt nativeID={emailHelpID} type="caption" color={theme.inkSecondary}>{addressHelp}</Txt>
              ) : null}
            </Row>
            {mode === 'signIn' ? (
              <Row>
                {/* "password", never "newPassword": the latter opens iOS's strong-password sheet over the fields. */}
                <PasswordField
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Password"
                  autoComplete="password"
                  revealed={revealed}
                  onToggleReveal={() => setRevealed((shown) => !shown)}
                  returnKeyType="go"
                  onSubmitEditing={() => canSubmit && submit()}
                />
                {email && !addressLooksWrong ? (
                  <Txt type="caption" color={theme.inkSecondary}>Signing in as {email.displayName}</Txt>
                ) : null}
              </Row>
            ) : (
              <Row>
                {/* Not here on purpose: anyone can type an address, so only the mailbox's owner picks the password. */}
                <Txt type="caption" color={theme.inkSecondary}>
                  {"We'll email you a link. You choose your password on the page it opens."}
                </Txt>
              </Row>
            )}
          </Section>

          {noteSection}

          <Section
            bare
            footer={
              mode === 'createAccount' ? (
                // App Review 1.2: agreeing to terms that rule out abuse is part of letting
                // people post where classmates read it.
                <Txt type="caption" color={theme.inkSecondary}>
                  By creating an account you agree to the{' '}
                  <Txt type="caption" color={theme.accent} onPress={() => Linking.openURL(AppLinks.terms)} accessibilityRole="link">Terms of use</Txt>
                  {' '}and{' '}
                  <Txt type="caption" color={theme.accent} onPress={() => Linking.openURL(AppLinks.privacy)} accessibilityRole="link">Privacy policy</Txt>
                  {". Abusive or objectionable posts aren't tolerated: they're removed, and the account that posted them is banned."}
                </Txt>
              ) : undefined
            }
          >
            <PrimaryButton title={mode === 'signIn' ? 'Sign in' : 'Create account'} busy={busy} disabled={!canSubmit} onPress={submit} />
          </Section>

          {mode === 'signIn' ? (
            <Section>
              <ActionRow
                title="Forgot password?"
                disabled={email === null || busy}
                onPress={() => email && run(async (service) => {
                  await service.sendPasswordReset(email);
                  setNote('Password reset sent to your DCU email.');
                })}
              />
            </Section>
          ) : null}
        </>
      )}
      <View style={styles.bottom} />
    </ListScroll>
  );
}

const styles = StyleSheet.create({
  intro: { marginHorizontal: Space.xs },
  input: { fontSize: 17, minHeight: 36 },
  bottom: { height: Space.xl },
});
