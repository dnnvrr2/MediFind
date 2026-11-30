import { Image, View } from 'react-native';
import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { Page, Card, Button, Text, colors, s } from '../components/ui';
import { Icon } from '../components/icon';

const WELCOME_KEY = 'medifind.welcome.seen.v1';

const features = [
  { icon: 'search' as const, title: 'Search nearby', detail: 'Find medicines and compare participating pharmacy listings.' },
  { icon: 'filter' as const, title: 'Refine results', detail: 'Filter by medicine type, brand or generic, stock, price, and distance.' },
  { icon: 'prescription' as const, title: 'Order with guidance', detail: 'Send prescriptions for pharmacist review, then follow order updates.' },
];

async function markWelcomeSeen() {
  await SecureStore.setItemAsync(WELCOME_KEY, 'yes');
}

export default function Welcome() {
  async function start() {
    await markWelcomeSeen();
    router.replace('/');
  }

  async function openManual() {
    await markWelcomeSeen();
    router.push('/help');
  }

  return <Page sectionGap={16}>
    <View style={{ alignItems: 'center', gap: 12, paddingTop: 20, paddingBottom: 4 }}>
      <Image source={require('../../assets/brand/mark.png')} accessibilityLabel="MediFind" style={{ width: 70, height: 70 }} />
      <Text accessibilityRole="header" style={[s.title, { textAlign: 'center' }]}>Welcome to MediFind</Text>
      <Text style={[s.muted, { textAlign: 'center', maxWidth: 420 }]}>Check nearby medicine availability and compare participating pharmacies.</Text>
    </View>
    {features.map((feature) => <Card key={feature.title}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 46, height: 46, borderRadius: 12, backgroundColor: colors.pale, alignItems: 'center', justifyContent: 'center' }}><Icon name={feature.icon} size={23} color={colors.teal} /></View>
        <View style={{ flex: 1, gap: 3 }}><Text style={s.heading}>{feature.title}</Text><Text style={s.muted}>{feature.detail}</Text></View>
      </View>
    </Card>)}
    <Button title="Get started" onPress={start} />
    <Button title="Read the user manual" secondary onPress={openManual} />
  </Page>;
}
