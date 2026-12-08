import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { usePrescriptions } from '../../state/prescriptions';
import { prescriptionLabel } from '../../domain/prescriptions';
import { orderTime } from '../../domain/orders';
import { Page, Text, Card, Button, Badge, SkeletonCards, colors, s } from '../../components/ui';
import { Icon } from '../../components/icon';
export default function Prescriptions() {
  const { records, loading, syncIssue, retrySync } = usePrescriptions();
  const [query, setQuery] = useState('');
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredRecords = records.filter(record => !normalizedQuery || [
    record.id,
    record.file.name,
    prescriptionLabel(record),
    orderTime(record.createdAt),
  ].some(value => String(value).toLocaleLowerCase().includes(normalizedQuery)));
  return <Page><View style={s.between}><View style={{ gap: 6 }}><Text accessibilityRole="header" style={s.title}>Prescriptions</Text></View><Button title="Upload prescription" icon="upload" onPress={() => router.push('/prescriptions/upload')} /></View>
    {loading && !records.length && <SkeletonCards count={2} label="Loading saved prescriptions" />}{!!syncIssue && <View style={{ gap: 8 }}><Text accessibilityRole="alert" style={{ color: '#9A5A00' }}>{syncIssue}</Text><Button title="Retry sync" secondary onPress={() => void retrySync()} /></View>}
    {!loading && records.length > 0 && <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 8, paddingLeft: 14 }}>
      <Icon name="search" color={colors.muted} />
      <TextInput accessibilityLabel="Search prescriptions by ID, file name, status, or date" placeholder="Search prescriptions" placeholderTextColor={colors.muted} value={query} onChangeText={setQuery} returnKeyType="search" autoCorrect={false} style={[s.input, { minWidth: 0, paddingLeft: 10 }]} />
      {!!query && <Pressable accessibilityRole="button" accessibilityLabel="Clear prescription search" onPress={() => setQuery('')} style={{ minWidth: 44, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}><Icon name="close" size={18} color={colors.muted} /></Pressable>}
    </View>}
    {!loading && !records.length ? <Card><Icon name="prescription" size={32} /><Text style={s.heading}>No prescriptions yet</Text></Card> : filteredRecords.map(record => <Card key={record.id}><View style={s.between}><Text style={s.heading}>{record.id}</Text><Badge text={prescriptionLabel(record)} warning={record.status === 'pending' || record.status === 'needs_clearer_photo'} neutral={record.status === 'draft' || record.status === 'rejected'} /></View><Text style={s.text}>{record.file.name}</Text><Text style={s.caption}>{orderTime(record.createdAt)}</Text><Button secondary title={record.status === 'draft' ? 'Continue draft' : 'View prescription'} onPress={() => router.push({ pathname: '/prescriptions/[id]', params: { id: record.id } })} /></Card>)}
    {!loading && records.length > 0 && !filteredRecords.length && <Card><Text style={s.heading}>No matching prescriptions</Text><Text style={s.muted}>Try another ID, file name, status, or date.</Text><Button title="Clear search" secondary onPress={() => setQuery('')} /></Card>}
  </Page>;
}
