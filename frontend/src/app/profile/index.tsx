import { View, Pressable, Image } from 'react-native';
import { router } from 'expo-router';
import { useProfile } from '../../state/profile';
import { Page, Card, Text, Button, colors, s } from '../../components/ui';
import { Icon } from '../../components/icon';
import { ProfileLinks } from '../../components/profile-links';

function Destination({ icon, title, detail, onPress }: { icon: 'orders' | 'prescription' | 'profile'; title: string; detail?: string; onPress: () => void }) {
  return <Pressable accessibilityRole="link" onPress={onPress} style={{ minHeight: 70, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 14, borderBottomWidth: 1, borderColor: colors.line }}><Icon name={icon} color={colors.teal} /><View style={{ flex: 1, gap: 3 }}><Text style={{ fontWeight: '600' }}>{title}</Text>{detail && <Text style={s.muted}>{detail}</Text>}</View></Pressable>;
}

export default function Profile() {
  const { profile, signOut } = useProfile();
  return <Page><View style={{ gap: 8 }}><Text accessibilityRole="header" style={s.title}>{profile ? 'Profile' : 'Account'}</Text></View>
    {profile ? <>
      <Card><View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}><View style={{ width: 58, height: 58, borderRadius: 29, overflow: 'hidden', backgroundColor: colors.pale, alignItems: 'center', justifyContent: 'center' }}>{profile.photoUrl ? <Image source={{ uri: profile.photoUrl }} accessibilityLabel={`${profile.fullName}'s profile photo`} style={{ width: 58, height: 58 }} /> : <Icon name="profile" size={30} color={colors.teal} />}</View><View style={{ flex: 1, gap: 4 }}><Text style={s.heading}>{profile.fullName}</Text><Text style={s.muted}>{profile.email}</Text></View></View><Button title="Edit profile" secondary icon="profile" onPress={() => router.push('/profile/edit')} /><Button title="Reset password" secondary icon="settings" onPress={() => router.push({ pathname: '/account/forgot-password', params: { email: profile.email, returnTo: '/profile' } })} /><Button title="Sign out" danger onPress={async () => { await signOut(); router.replace('/profile'); }} /></Card>
      <Card><Destination icon="orders" title="My orders" onPress={() => router.push('/orders')} /><Destination icon="prescription" title="Prescriptions" onPress={() => router.push('/prescriptions')} /></Card>
      {profile.isStaff && <Card><Destination icon="profile" title="Administration" detail="Staff pharmacy and catalog reviews" onPress={() => router.push('/admin')} /></Card>}
    </> : <>
      <Card><Button title="Sign in" icon="profile" onPress={() => router.push('/account/sign-in')} /><Button title="Create account" secondary onPress={() => router.push('/account/register')} /></Card>
    </>}
    <Card><Destination icon="profile" title={profile?.pharmacyStatus === 'Approved' ? 'Pharmacy dashboard' : profile?.pharmacyStatus ? 'My pharmacy application' : 'Partner with MediFind'} detail={profile?.pharmacyStatus === 'Approved' ? 'Manage your branch and staff' : profile?.pharmacyStatus ? `Application status: ${profile.pharmacyStatus}` : 'Apply as a branch owner or accept a staff invitation'} onPress={() => router.push(profile?.pharmacyStatus ? '/partner' : '/partnership')} /></Card>
    <Card><Destination icon="profile" title={profile?.isRider ? 'Rider dashboard' : 'Apply as rider'} detail={profile?.isRider ? 'Manage deliveries and availability' : 'Submit an application or check its review status'} onPress={() => router.push(profile?.isRider ? '/rider' : '/rider/apply')} /></Card>
    <ProfileLinks />
  </Page>;
}
