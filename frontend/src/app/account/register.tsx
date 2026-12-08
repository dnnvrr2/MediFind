import { useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useProfile, profileFieldIssues, validEmail } from '../../state/profile';
import { api } from '../../api/client';
import { Page, Back, Card, Button, Text, TextLink, s, colors } from '../../components/ui';
import { safeReturnTo, signedInDestination } from '../../domain/public-access';
import { CheckoutField } from '../../components/checkout-field';

export default function Register() {
  const { returnTo } = useLocalSearchParams<{ returnTo?: string }>();
  const destination = safeReturnTo(returnTo);
  const { register, verifySignup, resendSignup } = useProfile();
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const { firstNameIssue, lastNameIssue, phoneIssue } = profileFieldIssues({ firstName, lastName, phone });
  const emailIssue = validEmail(email) ? undefined : 'Enter a valid email address.';
  const passwordIssue = password.length < 8 ? 'Use at least 8 characters.' : undefined;
  const confirmIssue = !confirm ? 'Confirm your password.' : password !== confirm ? 'The passwords do not match.' : undefined;

  async function submit() {
    if (busy) return;
    setAttempted(true);
    setError('');
    setNotice('');
    if (firstNameIssue || lastNameIssue || emailIssue || phoneIssue || passwordIssue || confirmIssue) return;

    setBusy(true);
    const result = await register({ firstName, lastName, email, phone }, password);
    setBusy(false);
    if (!result.ok) {
      setError(result.issue);
      return;
    }
    setPassword('');
    setConfirm('');
    if ('needsVerification' in result) {
      setPendingEmail(result.email);
      setNotice(`We sent a 6-digit verification code to ${result.email}.`);
      return;
    }
    router.replace(signedInDestination(destination, result.isStaff, result.profile) as Parameters<typeof router.replace>[0]);
  }

  async function verifyCode() {
    if (busy || code.trim().length < 6) return;
    setBusy(true);
    setError('');
    const result = await verifySignup(pendingEmail, code);
    setBusy(false);
    if (!result.ok) {
      setError(result.issue);
      return;
    }
    router.replace(signedInDestination(destination, result.isStaff, result.profile) as Parameters<typeof router.replace>[0]);
  }

  async function resendCode() {
    if (busy || !pendingEmail) return;
    setBusy(true);
    setError('');
    setNotice('');
    const result = await resendSignup(pendingEmail);
    setBusy(false);
    if (!result.ok) setError(result.issue);
    else setNotice(`A new verification code was sent to ${pendingEmail}.`);
  }

  async function continueWithGoogle() {
    setError('');
    try {
      const url = api.googleAuthUrl();
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.assign(url);
      else await Linking.openURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start Google sign-in.');
    }
  }

  if (pendingEmail) {
    return (
      <Page>
        <Back title="Verify your email" onBack={() => { setPendingEmail(''); setCode(''); setError(''); setNotice(''); }} />
        <Card>
          <Text style={s.heading}>Check your inbox</Text>
          <Text style={s.muted}>{notice || `Enter the 6-digit verification code sent to ${pendingEmail}.`}</Text>
          <CheckoutField
            label="6-digit verification code"
            required
            value={code}
            onChangeText={value => setCode(value.replace(/[^0-9]/g, '').slice(0, 8))}
            keyboardType="number-pad"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={8}
            placeholder="Enter code from email"
          />
          {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
          <Button title={busy ? 'Verifying…' : 'Verify & continue'} disabled={busy || code.trim().length < 6} onPress={verifyCode} />
          <Button title="Resend verification code" secondary disabled={busy} onPress={resendCode} />
          <TextLink title="Use a different email" onPress={() => { setPendingEmail(''); setCode(''); setError(''); setNotice(''); }} />
        </Card>
      </Page>
    );
  }

  return <Page>
    <Back title="Create account" onBack={() => router.canGoBack() ? router.back() : router.replace('/')} />
    <Card>
      <CheckoutField label="First name" required error={attempted ? firstNameIssue : undefined} value={firstName} onChangeText={setFirstName} autoCapitalize="words" autoComplete="given-name" maxLength={120} />
      <CheckoutField label="Last name" required error={attempted ? lastNameIssue : undefined} value={lastName} onChangeText={setLastName} autoCapitalize="words" autoComplete="family-name" maxLength={120} />
      <CheckoutField label="Email address" required error={attempted ? emailIssue : undefined} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={254} />
      <CheckoutField label="Mobile number" required error={attempted ? phoneIssue : undefined} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={24} />
      <CheckoutField label="Password" required error={attempted ? passwordIssue : undefined} value={password} onChangeText={setPassword} secureTextEntry showPasswordToggle maxLength={128} />
      {!attempted && <Text style={s.caption}>Use at least 8 characters.</Text>}
      <CheckoutField label="Confirm password" required error={attempted ? confirmIssue : undefined} value={confirm} onChangeText={setConfirm} secureTextEntry showPasswordToggle maxLength={128} />
      {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
      <Button title={busy ? 'Creating account...' : 'Create account'} disabled={busy} onPress={submit} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
        <Text style={s.caption}>or</Text>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
      </View>
      <Button title="Continue with Google" secondary disabled={busy} onPress={continueWithGoogle} />
      <TextLink title="Privacy information" onPress={() => router.push('/privacy')} />
      <TextLink title="Terms information" onPress={() => router.push('/terms')} />
      <TextLink title="Already have an account? Sign in" onPress={() => router.push({ pathname: '/account/sign-in', params: { returnTo: destination } })} />
    </Card>
  </Page>;
}
