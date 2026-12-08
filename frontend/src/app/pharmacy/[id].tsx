import { View, Linking } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useCatalog, medicines, pharmacies, offers, money } from '../../data/catalog';
import { Page, Back, Badge, Button, SkeletonDetail, SkeletonList, Text, colors, s } from '../../components/ui';
import { DestinationMap } from '../../components/destination-map';
import { Icon } from '../../components/icon';
import { MedicineRow } from '../../components/medicine-row';

export default function PharmacyDetails() {
  const { status: catalogStatus } = useCatalog();
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = pharmacies.find(p => p.id === id);
  if (catalogStatus !== 'ready') return <Page><Back title="Pharmacy details" />{catalogStatus === 'loading' ? <><SkeletonDetail label="Loading pharmacy details" /><SkeletonList rows={3} label="Loading listed medicines" /></> : <Text style={s.muted}>Catalog unavailable. Try again shortly.</Text>}</Page>;
  if (!p) return <Page><Back title="Pharmacy not found" /></Page>;
  const listings = offers.filter(o => o.pharmacyId === id);
  return <Page><Back title="Pharmacy details" /><View style={{ gap: 16 }}>
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}><Icon name="pharmacy" size={28} color={colors.muted} /><Text style={[s.title, { flex: 1 }]}>{p.name}</Text></View>
    <View style={{ flexDirection: 'row', gap: 10 }}><Icon name="map-pin" size={20} color={colors.muted} /><Text style={[s.text, { flex: 1 }]}>{p.address}</Text></View>
    <View style={s.row}><Icon name="clock" size={20} color={colors.muted} /><Text style={s.muted}>{p.hours}</Text></View>{(p.contactNumbers?.length ? p.contactNumbers : [p.phone]).map((phone, index) => <View key={index} style={s.between}><Text style={s.muted}>{phone}</Text>{/^[+\d][\d\s()-]{6,}$/.test(phone) && <Button title={index === 0 ? 'Call pharmacy' : 'Call this number'} secondary onPress={() => Linking.openURL(`tel:${phone.replace(/[^+\d]/g, '')}`)} />}</View>)}<View style={s.row}><Badge text={p.isOpen ? "Open" : "Closed"} neutral={!p.isOpen} /><Badge text={p.acceptsOrders === false ? "Not accepting orders" : "Accepting orders"} neutral={p.acceptsOrders === false} /></View>
  </View><DestinationMap address={p.address} verifiedPoint={p.point} /><Text accessibilityRole="header" style={s.heading}>Listed medicines</Text><View style={s.list}>{listings.map((o, i) => {
    const m = medicines.find(m => m.id === o.medicineId)!;
    return <MedicineRow key={m.id} medicine={m} last={i === listings.length - 1} price={money(o.price)} stock={o.stock} actionLabel="Compare availability" onPress={() => router.push({ pathname: '/availability/[id]', params: { id: m.id } })} />;
  })}</View></Page>;
}
