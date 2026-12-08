import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import { useProfile } from '../../state/profile';
import { accountHome } from '../../domain/public-access';
import { Button, Card, Page, Text, colors, s } from '../../components/ui';
import { clearLatestDeepLink, getLatestDeepLink, parseDeepLinkParams, subscribeDeepLink } from '../../state/oauth-link';

function extractTokens(url: string | null | undefined, params: Record<string, string | string[] | undefined>) {
  const fromParams = (key: string) => (typeof params[key] === 'string' ? params[key] : '');
  const webUrl = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.href : '';
  const parsed = parseDeepLinkParams(url || getLatestDeepLink() || webUrl);
  const access = fromParams('access_token') || parsed.access_token || '';
  const refresh = fromParams('refresh_token') || parsed.refresh_token || '';
  const error = fromParams('error_description') || fromParams('error') || parsed.error_description || parsed.error || '';
  return { access, refresh, error };
}

export default function AuthCallback() {
  const params = useLocalSearchParams<{ access_token?: string; refresh_token?: string; error?: string; error_description?: string }>();
  const linkUrl = Linking.useURL();
  const [capturedUrl, setCapturedUrl] = useState<string | null>(() => getLatestDeepLink());
  const { completeOAuth } = useProfile();
  const [issue, setIssue] = useState('');
  const startedRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const unsub = subscribeDeepLink(url => setCapturedUrl(url));
    void Linking.getInitialURL().then(url => {
      if (url && mountedRef.current) setCapturedUrl(prev => prev || url);
    }).catch(() => undefined);
    return () => {
      mountedRef.current = false;
      unsub();
    };
  }, []);

  const effectiveUrl = linkUrl || capturedUrl;
  const { access, refresh, error } = extractTokens(effectiveUrl, params);

  useEffect(() => {
    if (startedRef.current) return;
    if (error) {
      startedRef.current = true;
      clearLatestDeepLink();
      setIssue(error);
      return;
    }
    if (!access || !refresh) return;

    startedRef.current = true;
    clearLatestDeepLink();
    completeOAuth(access, refresh).then(result => {
      if (!mountedRef.current) return;
      if (!result.ok) {
        setIssue(result.issue);
        return;
      }
      router.replace(accountHome(result.profile));
    }).catch(() => {
      if (mountedRef.current) setIssue('Could not finish signing in. Please try again.');
    });
  }, [access, refresh, error, completeOAuth]);

  useEffect(() => {
    if (startedRef.current || issue) return;
    const timer = setTimeout(() => {
      if (!startedRef.current && mountedRef.current) {
        setIssue('Google sign-in did not return a session. Please try again.');
      }
    }, 10000);
    return () => clearTimeout(timer);
  }, [issue]);

  return (
    <Page>
      <Card>
        {issue ? (
          <>
            <Text style={s.heading}>Could not complete sign-in</Text>
            <Text accessibilityRole="alert" style={{ color: colors.danger }}>{issue}</Text>
            <Button title="Back to sign in" onPress={() => router.replace('/account/sign-in')} />
          </>
        ) : (
          <View style={{ alignItems: 'center', gap: 12, paddingVertical: 16 }}>
            <ActivityIndicator color={colors.teal} />
            <Text style={s.muted}>Completing sign-in…</Text>
          </View>
        )}
      </Card>
    </Page>
  );
}
