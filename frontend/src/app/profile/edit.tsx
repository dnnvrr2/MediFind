import { useState } from 'react';
import { Image, View } from 'react-native';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useProfile, profileFieldIssues } from '../../state/profile';
import { Page, Back, Card, Button, Text, TextLink, s, colors } from '../../components/ui';
import { CheckoutField } from '../../components/checkout-field';

export default function EditProfile() {
  const { profile, update, updatePhoto } = useProfile();
  const [firstName, setFirstName] = useState(profile?.firstName ?? '');
  const [lastName, setLastName] = useState(profile?.lastName ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState('');

  if (!profile) return <Page><Back title="Edit profile" /><Card><Text style={s.text}>Sign in to edit your profile.</Text><Button title="Sign in" onPress={() => router.replace('/account/sign-in')} /></Card></Page>;

  const { firstNameIssue, lastNameIssue, phoneIssue } = profileFieldIssues({ firstName, lastName, phone });

  async function choosePhoto() {
    if (photoBusy) return;
    setPhotoBusy(true);
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.82 });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const mimeType = asset.mimeType ?? 'image/jpeg';
      const name = asset.fileName ?? (mimeType === 'image/png' ? 'profile.png' : 'profile.jpg');
      const uploaded = await updatePhoto({ uri: asset.uri, name, mimeType });
      if (!uploaded.ok) setError(uploaded.issue);
    } catch { setError('The photo could not be selected or uploaded. Try another JPG or PNG photo up to 5 MB.'); }
    finally { setPhotoBusy(false); }
  }

  async function submit() {
    if (busy) return;
    setAttempted(true);
    setError('');
    if (firstNameIssue || lastNameIssue || phoneIssue) return;

    setBusy(true);
    const result = await update({ firstName, lastName, phone });
    setBusy(false);
    if (!result.ok) {
      setError(result.issue);
      return;
    }
    router.replace('/profile');
  }

  return <Page>
    <Back title="Edit profile" onBack={() => router.replace('/profile')} />
    <Card>
      <View style={{ alignItems: 'center', gap: 12 }}>
        <View style={{ width: 84, height: 84, overflow: 'hidden', borderRadius: 42, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.pale, alignItems: 'center', justifyContent: 'center' }}>
          {profile.photoUrl ? <Image source={{ uri: profile.photoUrl }} accessibilityLabel="Current profile photo" style={{ width: 84, height: 84 }} /> : <Text style={{ color: colors.teal, fontSize: 30, fontWeight: '700' }}>{profile.firstName?.charAt(0)?.toUpperCase() || 'M'}</Text>}
        </View>
        <Button title={photoBusy ? 'Saving photo…' : profile.photoUrl ? 'Change profile photo' : 'Add profile photo'} secondary icon="camera" disabled={photoBusy || busy} onPress={choosePhoto} />
      </View>
      <CheckoutField label="First name" required value={firstName} onChangeText={setFirstName} error={attempted ? firstNameIssue : undefined} autoCapitalize="words" autoComplete="given-name" maxLength={120} />
      <CheckoutField label="Last name" required value={lastName} onChangeText={setLastName} error={attempted ? lastNameIssue : undefined} autoCapitalize="words" autoComplete="family-name" maxLength={120} />
      <CheckoutField label="Email address" value={profile.email} editable={false} />
      <CheckoutField label="Mobile number" required value={phone} onChangeText={setPhone} error={attempted ? phoneIssue : undefined} keyboardType="phone-pad" maxLength={24} />
      <Text style={s.caption}>Email changes are not available yet.</Text>
      {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
      <Button title={busy ? 'Saving changes...' : 'Save changes'} disabled={busy} onPress={submit} />
      <TextLink title="Cancel" onPress={() => router.replace('/profile')} />
    </Card>
  </Page>;
}
