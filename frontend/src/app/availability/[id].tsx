import { useEffect, useState } from 'react';
import { Modal, Pressable, View, ScrollView } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useCatalog, medicines, pharmacies, offers, money } from '../../data/catalog';
import { addItem } from '../../domain/cart';
import { useCart } from '../../state/cart';
import { Page, Back, Card, Badge, Button, Quantity, SkeletonCards, TextLink, Text, colors, s } from '../../components/ui';
import { useLocation } from '../../state/location';
import { matchesArea } from '../../domain/locations';
import { LocationPicker } from '../../components/location-picker';
import { useProfile } from '../../state/profile';
import { usePrescriptions } from '../../state/prescriptions';
import { Icon } from '../../components/icon';

export default function Availability() {
  const { status: catalogStatus } = useCatalog();
  const { id, pharmacy, qty } = useLocalSearchParams<{ id: string; pharmacy?: string; qty?: string }>();
  const { profile } = useProfile();
  const { records } = usePrescriptions();
  const { area } = useLocation();
  const m = medicines.find(x => x.id === id);
  const approvedRecord = records.find(record => (record.status === 'approved' || record.status === 'partially_approved') && record.approved.some(line => line.medicineId === id));
  const [selected, setSelected] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [replace, setReplace] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => { setSelected(typeof pharmacy === 'string' ? pharmacy : ''); setQuantity(Math.max(1, Math.min(99, Number(qty) || 1))); setReplace(false); setMessage(''); }, [id, pharmacy, qty]);
  const { items, setItems } = useCart();
  const listings = offers.filter(o => o.medicineId === id && pharmacies.some(p => p.id === o.pharmacyId && matchesArea(p.address, area)));
  const offer = listings.find(o => o.pharmacyId === selected);
  function uploadPrescription() {
    const destination = '/prescriptions/upload';
    if (!profile) { router.push({ pathname: '/account/sign-in', params: { returnTo: destination } }); return; }
    router.push('/prescriptions/upload');
  }
  const existing = items.find(i => i.medicineId === id && i.pharmacyId === selected)?.quantity ?? 0;
  const available = offer ? offer.stock - existing : 0;
  function add(confirm = false) {
    if (!m || !offer) return;
    if (!profile) { router.push({ pathname: '/account/sign-in', params: { returnTo: `/availability/${id}?pharmacy=${encodeURIComponent(selected)}&qty=${quantity}` } }); return; }
    const result = addItem(items, m.id, selected, quantity, confirm);
    if (result.kind === 'replace') return setReplace(true);
    if (result.kind === 'added') { setItems(result.items); setReplace(false); router.push('/cart'); }
    else { setMessage(result.kind === 'stock' ? 'The quantity exceeds available stock, including items already in your cart.' : 'This item cannot be added. Please check its availability.'); setReplace(false); }
  }
  if (catalogStatus !== 'ready') return <Page><Back title="Choose a pharmacy" />{catalogStatus === 'loading' ? <SkeletonCards count={3} label="Loading pharmacy availability" /> : <Text style={s.muted}>Catalog unavailable. Try again shortly.</Text>}</Page>;
  if (!m) return <Page><Back title="Medicine not found" /></Page>;
  return <Page><Back title="Choose a pharmacy" /><LocationPicker />
    <View style={{ gap: 6 }}><Text style={s.heading}>{m.name}</Text><Text style={s.text}>{m.strength} · {m.form}</Text><Text style={s.muted}>Prices per {m.unit}.</Text></View>
    <View style={{ gap: 12 }}>{listings.map(o => {
      const p = pharmacies.find(p => p.id === o.pharmacyId)!;
      const chosen = selected === p.id;
      return <View key={p.id} style={{ borderWidth: 2, borderColor: chosen ? colors.teal : colors.line, backgroundColor: colors.white, borderRadius: 10, padding: 16, gap: 4 }}>
        <Pressable accessibilityRole="radio" aria-checked={chosen} aria-disabled={!o.stock || p.acceptsOrders === false} accessibilityState={{ checked: chosen, disabled: !o.stock || p.acceptsOrders === false }} accessibilityLabel={`${p.name}, ${money(o.price)} per ${m.unit}, ${o.stock} available${p.acceptsOrders === false ? ', not accepting orders' : ''}`} disabled={!o.stock || p.acceptsOrders === false} onPress={() => { setSelected(p.id); setQuantity(1); setMessage(''); }} style={{ gap: 12, minHeight: 88 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}><View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: chosen ? 0 : 1.5, borderColor: '#83958D', backgroundColor: chosen ? colors.teal : 'transparent', alignItems: 'center', justifyContent: 'center', marginTop: 2 }}>{chosen && <Icon name="check" color={colors.white} size={16} />}</View><View style={{ flex: 1, gap: 5 }}><Text style={s.heading}>{p.name}</Text><Text style={s.muted}>{p.address}</Text></View></View>
          <View style={s.between}><Badge text={o.stock === 0 ? 'Out of stock' : o.stock <= 6 ? `Low stock · ${o.stock} ${m.unit}s` : `${o.stock} ${m.unit}s available`} warning={o.stock > 0 && o.stock <= 6} neutral={o.stock === 0} /><View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}><Text style={s.price}>{money(o.price)}</Text><Text style={s.muted}>/ {m.unit}</Text></View></View>
        </Pressable><TextLink title="View pharmacy details" onPress={() => router.push({ pathname: '/pharmacy/[id]', params: { id: p.id } })} />
        {chosen && !m.prescription && <View style={{ gap: 16, paddingTop: 16, borderTopWidth: 1, borderColor: colors.line }}>
          {existing > 0 && <Text style={s.muted}>{existing} already in your cart</Text>}
          <View style={s.between}><Text style={s.text}>Quantity ({m.unit}s)</Text><Quantity value={quantity} max={available} onChange={setQuantity} /></View>
          <View style={s.between}><Text style={s.text}>Item subtotal</Text><Text style={s.price}>{money(o.price * quantity)}</Text></View>
          {!!message && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{message}</Text>}
          <Button title={profile ? "Add to cart" : "Sign in to add to cart"} icon="cart" disabled={available < quantity || p.acceptsOrders === false} onPress={() => add()} />
          {p.acceptsOrders === false && <Text style={s.muted}>This pharmacy is not accepting orders right now.</Text>}
          {available < quantity && <Text style={s.muted}>All available units are already in your cart.</Text>}
        </View>}
      </View>;
    })}</View>
    {!listings.length && <View style={{ gap: 10 }}><Text style={s.heading}>{m.prescription ? approvedRecord ? 'No approved listing in this area' : 'Availability is hidden until review' : 'No pharmacy listings in this area'}</Text><Text style={s.muted}>{m.prescription ? approvedRecord ? 'Your pharmacist approval is saved. Try another location or contact the pharmacy.' : 'Submit your prescription to a pharmacy. Stock and prices will appear after pharmacist approval.' : 'Change your location or try another medicine.'}</Text></View>}
    {m.prescription && (approvedRecord ? <Card><Text style={s.heading}>Prescription approved</Text><Text style={s.muted}>Choose from the medicines and quantities approved by your pharmacist.</Text><Button title="View approved items" icon="prescription" onPress={() => router.push({ pathname: '/prescriptions/[id]', params: { id: approvedRecord.id } })} /></Card> : listings.length ? <Card><Text style={s.heading}>Prescription approval found</Text><Text style={s.muted}>Your approved medicine is available. Refresh your prescription history to view its approved quantities.</Text><Button title="Open prescription history" icon="prescription" onPress={() => router.push('/prescriptions')} /></Card> : <Card><Text style={s.heading}>Check prescription availability</Text><Text style={s.muted}>Send your prescription file to a pharmacist for review. Branch stock and prices stay hidden until approval.</Text><Button title={profile ? "Upload prescription" : "Sign in to upload a prescription"} icon="upload" onPress={uploadPrescription} /></Card>)}
    <Modal visible={replace} transparent animationType="fade" onRequestClose={() => setReplace(false)}>
      <View style={{ flex: 1, backgroundColor: '#162A2480', justifyContent: 'center', padding: 24 }}><ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', width: '100%', maxWidth: 440, alignSelf: 'center' }}><Card>
        <Text accessibilityRole="header" style={s.heading}>Switch pharmacy?</Text><Text style={s.text}>Your cart contains items from {pharmacies.find(p => p.id === items[0]?.pharmacyId)?.name}. Adding this item from {pharmacies.find(p => p.id === selected)?.name} will replace those items. One pharmacy per cart.</Text>
        <Button title="Keep current cart" secondary onPress={() => setReplace(false)} /><Button title="Replace cart and add item" onPress={() => add(true)} />
      </Card></ScrollView></View>
    </Modal>
  </Page>;
}
