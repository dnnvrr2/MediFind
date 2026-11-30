import { View } from 'react-native';
import { router } from 'expo-router';
import { Page, Card, Button, Text, colors, s } from '../components/ui';
import { Icon, type IconName } from '../components/icon';
import { SupportContact } from '../components/public-information';

const steps: { icon: IconName; title: string; detail: string }[] = [
  { icon: 'search', title: 'Find a medicine', detail: 'Search by medicine name or generic. Expand Filters to choose OTC or prescription, brand or generic, stock, price, distance, and sort order.' },
  { icon: 'pharmacy', title: 'Compare pharmacies', detail: 'Open a listing to review its location, hours, price, and reported stock. Pharmacy information can change, so confirm with the branch before travelling.' },
  { icon: 'prescription', title: 'Send a prescription', detail: 'Sign in, upload a JPG, PNG, or PDF, and select a pharmacy. A pharmacist reviews it before prescription items can be ordered.' },
  { icon: 'cart', title: 'Place an order', detail: 'Add eligible items to your cart, choose pickup or delivery, and submit the request. Payment in this build is cash at pickup or delivery.' },
  { icon: 'orders', title: 'Follow order status', detail: 'Open Orders to see the latest recorded status. An order is not accepted until the pharmacy confirms it.' },
  { icon: 'bell', title: 'Check updates and profile', detail: 'Use the bell icon for recorded order and prescription updates. Edit your account details and add a profile photo from Profile.' },
];

export default function Help() {
  return <Page>
    <Text accessibilityRole="header" style={s.title}>User manual</Text>
    <Text style={s.muted}>A quick guide to searching, ordering, and managing your account.</Text>
    {steps.map((step, index) => <Card key={step.title}>
      <ViewRow icon={step.icon} index={index + 1} title={step.title} detail={step.detail} />
    </Card>)}
    <Button title="Search medicines" icon="search" onPress={() => router.push('/search')} />
    <SupportContact />
  </Page>;
}

function ViewRow({ icon, index, title, detail }: { icon: IconName; index: number; title: string; detail: string }) {
  return <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14 }}>
    <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: colors.pale, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={22} color={colors.teal} />
    </View>
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={s.caption}>STEP {index}</Text>
      <Text style={s.heading}>{title}</Text>
      <Text style={s.muted}>{detail}</Text>
    </View>
  </View>;
}
