import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import { api, ApiError } from '../../api/client';
import { Page, Back, Card, Button, Text, s, colors } from '../../components/ui';
import { CheckoutField } from '../../components/checkout-field';
import { getLatestDeepLink, parseDeepLinkParams } from '../../state/oauth-link';

export default function ResetPassword() {
  const params = useLocalSearchParams<{ uid?: string; token?: string; access_token?: string; token_hash?: string; email?: string }>();
  const linkUrl = Linking.useURL();
  const fragment = useMemo(() => parseDeepLinkParams(linkUrl || getLatestDeepLink()), [linkUrl]);
  const accessToken = (typeof params.access_token === 'string' ? params.access_token : '') || fragment.access_token || '';
  const tokenHash = (typeof params.token_hash === 'string' ? params.token_hash : '') || fragment.token_hash || (typeof params.token === 'string' ? params.token : '');
  const hasResetLink = !!accessToken || !!tokenHash;

  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const canSubmitWithCode = email.trim().includes('@') && code.trim().length >= 6;
  const canSubmit = (hasResetLink || canSubmitWithCode) && password.length >= 8 && password === confirm;

  return (
    <Page>
      <Back title="Choose a new password" onBack={() => router.replace('/account/sign-in')} />
      <Card>
        {done ? (
          <Text style={s.heading}>Password updated</Text>
        ) : (
          <Text style={s.muted}>
            {hasResetLink ? 'Use at least 8 characters.' : 'Enter the 6-digit code sent to your email and choose a new password (at least 8 characters).'}
          </Text>
        )}
        {!done && (
          <>
            {!hasResetLink && (
              <>
                <CheckoutField label="Email address" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={254} />
                <CheckoutField label="6-digit reset code" value={code} onChangeText={value => setCode(value.replace(/[^0-9]/g, '').slice(0, 8))} keyboardType="number-pad" autoCapitalize="none" autoCorrect={false} maxLength={8} placeholder="Enter code from email" />
              </>
            )}
            <CheckoutField label="New password" value={password} onChangeText={setPassword} secureTextEntry showPasswordToggle autoCapitalize="none" maxLength={128} />
            <CheckoutField label="Confirm new password" value={confirm} onChangeText={setConfirm} secureTextEntry showPasswordToggle autoCapitalize="none" maxLength={128} />
            {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
            <Button
              title={busy ? 'Updating…' : 'Update password'}
              disabled={busy || !canSubmit}
              onPress={async () => {
                setBusy(true);
                setError('');
                try {
                  await api.confirmPasswordReset(
                    accessToken,
                    tokenHash,
                    password,
                    hasResetLink ? undefined : { email, code },
                  );
                  setDone(true);
                  setPassword('');
                  setConfirm('');
                  setCode('');
                } catch (e) {
                  setError(e instanceof ApiError ? e.message : 'Could not reset your password. Check your code and try again.');
                } finally {
                  setBusy(false);
                }
              }}
            />
          </>
        )}
        <Button title="Sign in" secondary onPress={() => router.replace('/account/sign-in')} />
      </Card>
    </Page>
  );
}
