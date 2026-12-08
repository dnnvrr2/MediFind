import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useOrders } from '../../state/orders';
import { isCurrentOrder, orderTime } from '../../domain/orders';
import { money } from '../../data/catalog';
import { Page, Back, Button, SkeletonCards, Text, colors, s } from '../../components/ui';
import { Icon } from '../../components/icon';
import { OrderStatusBadge } from '../../components/order-status';

export default function Orders() {
  const { orders, loading, syncIssue } = useOrders();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const previous = tab === 'previous';
  const shown = orders.filter(order => isCurrentOrder(order) !== previous);
  const initialLoading = loading && !orders.length;
  return <Page><Back title="My Orders" onBack={() => router.navigate('/')} /><Text style={s.muted}>Orders are saved to your account.</Text>{!!syncIssue && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{syncIssue}</Text>}
    <View accessibilityRole="tablist" style={s.row}>{['current', 'previous'].map(value => {
      const selected = (value === 'previous') === previous;
      return <Pressable key={value} accessibilityRole="tab" aria-selected={selected} accessibilityState={{ selected }} onPressIn={() => router.setParams({ tab: value })} onPress={() => undefined} style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 18, justifyContent: 'center', borderBottomWidth: 2, borderColor: selected ? colors.teal : 'transparent', opacity: pressed ? 0.78 : 1 })}><Text style={{ fontWeight: '600', color: selected ? colors.teal : colors.muted }}>{value === 'previous' ? 'Previous' : 'Current'}</Text></Pressable>;
    })}</View>
    {initialLoading ? <SkeletonCards count={3} label="Loading saved orders" /> : <>
      <Text style={s.muted}>{shown.length} {shown.length === 1 ? 'order' : 'orders'}</Text>
      {shown.map(order => <Pressable key={order.id} accessibilityRole="link" accessibilityLabel={`View order ${order.id}`} onPress={() => router.push({ pathname: '/orders/[id]', params: { id: order.id } })} style={({ pressed }) => [s.card, { backgroundColor: pressed ? colors.neutral : colors.white, transform: [{ scale: pressed ? 0.992 : 1 }] }]}>
        <View style={s.between}><Text style={s.heading}>#{order.id}</Text><OrderStatusBadge status={order.status} /></View><Text style={s.caption}>{orderTime(order.createdAt)}</Text>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Icon name="pharmacy" size={20} color={colors.muted} /><Text style={{ flex: 1, fontWeight: '600' }}>{order.pharmacy.name}</Text></View>
        <Text style={s.muted}>{order.lines.length} {order.lines.length === 1 ? 'item' : 'items'} · {order.method === 'pickup' ? 'Pickup' : 'Delivery'} · {order.payment}</Text>
        <View style={s.between}><Text style={s.price}>{money(order.total)}</Text><View style={s.row}><Text style={s.link}>View details</Text></View></View>
      </Pressable>)}
      {!shown.length && <View style={{ alignItems: 'center', paddingVertical: 32, gap: 16 }}><Icon name="orders" size={40} color={colors.muted} /><Text style={s.heading}>{previous ? 'No previous orders' : 'No current orders'}</Text><Button title="Browse medicines" onPress={() => router.push('/search')} /></View>}
    </>}
  </Page>;
}
