import { useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useProfile } from '../../state/profile';
import { api } from '../../api/client';
import { Page, Back, Card, Button, Text, TextLink, s, colors } from '../../components/ui';
import { safeReturnTo, signedInDestination } from '../../domain/public-access';
import { CheckoutField } from '../../components/checkout-field';

export default function SignIn() {
  const { returnTo } = useLocalSearchParams<{ returnTo?: string }>();
  const destination = safeReturnTo(returnTo);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const { signIn } = useProfile();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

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

  return (
    <Page>
      <Back title="Sign in" onBack={() => router.canGoBack() ? router.back() : router.replace('/')} />
      <Card>
        <CheckoutField
          error={attempted && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? 'Enter a valid email address.' : undefined}
          label="Email address"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={254}
        />
        <CheckoutField
          error={attempted && password.length < 8 ? 'Use at least 8 characters.' : undefined}
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          showPasswordToggle
          autoCapitalize="none"
          maxLength={128}
        />
        <TextLink title="Forgot password?" onPress={() => router.push({ pathname: '/account/forgot-password', params: { returnTo: destination } })} />
        {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
        <Button
          title={busy ? 'Signing in...' : 'Sign in'}
          disabled={busy}
          onPress={async () => {
            if (busy) return;
            setAttempted(true);
            setBusy(true);
            setError('');
            const result = await signIn(email, password);
            setBusy(false);
            if (!result.ok) {
              setError(result.issue);
              return;
            }
            setPassword('');
            router.replace(signedInDestination(destination, result.isStaff, result.profile) as Parameters<typeof router.replace>[0]);
          }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
          <Text style={s.caption}>or</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
        </View>
        <Button title="Continue with Google" secondary disabled={busy} onPress={continueWithGoogle} />
        <TextLink title="Create an account" onPress={() => router.push({ pathname: '/account/register', params: { returnTo: destination } })} />
      </Card>
    </Page>
  );
}
