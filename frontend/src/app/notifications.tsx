import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Back, Badge, Button, Card, Page, SkeletonCards, Text, colors, s } from '../components/ui';
import { useNotifications } from '../state/notifications';

export default function Notifications() {
  const { notifications, unreadCount, loading, issue, refresh, markRead, markAllRead } = useNotifications();
  function open(id: number, kind: 'order' | 'prescription', reference: string) {
    void markRead(id);
    router.push(kind === 'order' ? { pathname: '/orders/[id]', params: { id: reference } } : { pathname: '/prescriptions/[id]', params: { id: reference } });
  }
  return <Page><View style={s.between}><Back title="Updates" /><Badge text={`${unreadCount} unread`} neutral={!unreadCount} /></View>
    {!!issue && <View style={{ gap: 8 }}><Text accessibilityRole="alert" style={s.muted}>{issue}</Text><Button title="Refresh updates" secondary onPress={() => void refresh()} /></View>}
    {!!unreadCount && <Button title="Mark all as read" secondary onPress={() => void markAllRead()} />}
    {loading && !notifications.length && <SkeletonCards count={3} label="Loading updates" />}
    {!loading && !notifications.length && <Card><Text style={s.heading}>No updates yet</Text><Text style={s.muted}>Order and prescription status changes will appear here.</Text></Card>}
    {notifications.map(row => <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`${row.read_at ? 'Read' : 'Unread'} ${row.title}: ${row.message}`} onPress={() => open(row.id, row.kind, row.reference)} style={({ pressed }) => ({ backgroundColor: row.read_at ? colors.white : '#F0F8F5', borderWidth: 1, borderColor: row.read_at ? colors.line : colors.teal, borderRadius: 12, padding: 18, gap: 9, opacity: pressed ? 0.8 : 1 })}>
      <View style={s.between}><Text style={s.heading}>{row.title}</Text><Badge text={row.read_at ? 'Read' : 'New'} warning={!row.read_at} neutral={!!row.read_at} /></View>
      <Text style={s.text}>{row.message}</Text>
      <View style={s.between}><Text style={s.caption}>{row.kind === 'order' ? `Order ${row.reference}` : `Prescription ${row.reference}`}</Text><Text style={s.caption}>{new Date(row.created_at).toLocaleString()}</Text></View>
    </Pressable>)}
  </Page>;
}
