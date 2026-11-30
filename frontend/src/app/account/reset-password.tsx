import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import { api, ApiError } from '../../api/client';
import { Page, Back, Card, Button, Text, s, colors } from '../../components/ui';
import { CheckoutField } from '../../components/checkout-field';

export default function ResetPassword() {
  const params = useLocalSearchParams<{ uid?: string; token?: string; access_token?: string; token_hash?: string }>();
  const linkUrl = Linking.useURL();
  const fragment = useMemo(() => {
    if (!linkUrl) return new URLSearchParams();
    try { return new URLSearchParams(new URL(linkUrl).hash.replace(/^#/, '')); } catch { return new URLSearchParams(); }
  }, [linkUrl]);
  const accessToken = (typeof params.access_token === 'string' ? params.access_token : '') || fragment.get('access_token') || '';
  const tokenHash = (typeof params.token_hash === 'string' ? params.token_hash : '') || fragment.get('token_hash') || (typeof params.token === 'string' ? params.token : '');
  const hasResetLink = !!accessToken || !!tokenHash;
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  return <Page><Back title="Choose a new password" onBack={() => router.replace('/account/sign-in')} /><Card>{done ? <Text style={s.heading}>Password updated</Text> : <Text style={s.muted}>Use at least 8 characters.</Text>}{!done && <>{!hasResetLink ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>This reset link is incomplete. Request a new one.</Text> : <><CheckoutField label="New password" value={password} onChangeText={setPassword} secureTextEntry showPasswordToggle autoCapitalize="none" maxLength={128} /><CheckoutField label="Confirm new password" value={confirm} onChangeText={setConfirm} secureTextEntry showPasswordToggle autoCapitalize="none" maxLength={128} /></>}{!!error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}{hasResetLink && <Button title={busy ? 'Updating…' : 'Update password'} disabled={busy || password.length < 8 || password !== confirm} onPress={async () => { setBusy(true); setError(''); try { await api.confirmPasswordReset(accessToken, tokenHash, password); setDone(true); setPassword(''); setConfirm(''); } catch (e) { setError(e instanceof ApiError ? e.message : 'Could not reset your password. Request a new link and try again.'); } finally { setBusy(false); } }} />}</>}<Button title="Sign in" secondary onPress={() => router.replace('/account/sign-in')} /></Card></Page>;
}
