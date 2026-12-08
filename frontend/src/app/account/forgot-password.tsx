import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { safeReturnTo } from '../../domain/public-access';
import { api, ApiError } from '../../api/client';
import { Page, Back, Card, Button, Text, colors, s } from '../../components/ui';
import { CheckoutField } from '../../components/checkout-field';

export default function ForgotPassword() {
  const { returnTo, email: initialEmail } = useLocalSearchParams<{ returnTo?: string; email?: string }>();
  const destination = safeReturnTo(returnTo);
  const [email, setEmail] = useState(typeof initialEmail === 'string' ? initialEmail : '');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const normalizedEmail = email.trim().toLowerCase();

  return (
    <Page>
      <Back title="Reset password" onBack={() => router.replace({ pathname: '/account/sign-in', params: { returnTo: destination } })} />
      <Card>
        {submitted && <Text style={s.heading}>Check your email</Text>}
        <Text style={s.muted}>
          {submitted
            ? 'If an account matches that email, we sent a 6-digit reset code and link to your inbox.'
            : 'Enter your email address to receive a password reset code and link.'}
        </Text>
        {!submitted ? (
          <>
            <CheckoutField label="Email address" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={254} />
            {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
            <Button
              title={busy ? 'Sending…' : 'Send reset code'}
              disabled={busy || !normalizedEmail}
              onPress={async () => {
                setBusy(true);
                setError('');
                try {
                  await api.requestPasswordReset(normalizedEmail);
                  setSubmitted(true);
                } catch (e) {
                  setError(e instanceof ApiError ? e.message : 'Could not request a reset email. Try again.');
                } finally {
                  setBusy(false);
                }
              }}
            />
          </>
        ) : (
          <Button
            title="Enter 6-digit code"
            onPress={() => router.push({ pathname: '/account/reset-password', params: { email: normalizedEmail } })}
          />
        )}
        <Button title="Sign in" secondary onPress={() => router.replace({ pathname: '/account/sign-in', params: { returnTo: destination } })} />
      </Card>
    </Page>
  );
}
