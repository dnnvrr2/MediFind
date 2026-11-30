import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Icon, type IconName } from '../components/icon';
import { Back, Badge, Button, Card, DetailRow, FilterChips, Page, Text, TextLink, colors, s } from '../components/ui';
import { CheckoutField } from '../components/checkout-field';
import { ProfileLinks } from '../components/profile-links';
import { AreaMap } from '../components/area-map';
import { AdminRiders } from '../components/admin-riders';
import { useProfile } from '../state/profile';
import { reviewRecord, reviewCounts, type MedicineReviewStatus } from '../domain/admin';
import { api, ApiError, type AdminPharmacy, type AdminMedicine, type AdminPharmacist, type AdminEvent, type AdminDocument } from '../api/client';

type Status = AdminPharmacy['status'];
type Pharmacy = AdminPharmacy & { date: string };
type Medicine = AdminMedicine & { date: string };
type Tab = 'dashboard' | 'pharmacies' | 'catalog' | 'pharmacists' | 'riders' | 'profile';
const displayDate = (value: string) => new Date(value).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' });
const pharmacyRow = (row: AdminPharmacy): Pharmacy => ({ ...row, date: displayDate(row.created_at) });
const medicineRow = (row: AdminMedicine): Medicine => ({ ...row, date: displayDate(row.created_at) });
const a = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stack: { gap: 8, flex: 1, minWidth: 0 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  icon: { width: 48, height: 48, borderRadius: 10, backgroundColor: colors.pale, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#AEBFB7', borderRadius: 8, paddingHorizontal: 14, backgroundColor: colors.white },
});
function StatusBadge({ status }: { status: string }) {
  if (status === 'Rejected') return <View style={{ backgroundColor: '#FCECEB', borderRadius: 5, paddingHorizontal: 9, paddingVertical: 4, alignSelf: 'flex-start' }}><Text style={[s.caption, { color: colors.danger }]}>{status}</Text></View>;
  return <Badge text={status} warning={status === 'Pending'} neutral={status === 'Needs Info'} />;
}
function IconTile({ name }: { name: IconName }) { return <View style={a.icon}><Icon name={name} size={26} /></View>; }
function Filters<T extends string>({ values, selected, onChange }: { values: readonly T[]; selected: T; onChange: (value: T) => void }) {
  return <FilterChips options={values.map(value => ({ value, label: value }))} selected={selected} onSelect={onChange} accessibilityLabel="Filter records by status" />;
}
function RecordSearch({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return <View style={a.search}><Icon name="search" size={22} color={colors.muted} /><TextInput accessibilityLabel={placeholder} placeholder={placeholder} placeholderTextColor={colors.muted} value={value} onChangeText={onChange} autoCorrect={false} style={s.input} />{!!value && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChange('')} style={{ minHeight: 48, minWidth: 36, alignItems: 'center', justifyContent: 'center' }}><Icon name="close" size={18} color={colors.muted} /></Pressable>}</View>;
}
function History({ events }: { events: AdminEvent[] }) {
  return <Card><Text style={s.heading}>Review history</Text>{events.length ? events.map(event => <View key={event.id} style={{ gap: 6, paddingBottom: 16, borderBottomWidth: 1, borderColor: colors.line }}><View style={s.between}><StatusBadge status={event.status} /><Text style={s.caption}>{new Date(event.created_at).toLocaleString('en-PH')}</Text></View><Text style={s.muted}>{event.actor_email}</Text>{!!event.previous_status && <Text style={s.muted}>Previously {event.previous_status}</Text>}{!!event.notes && <Text style={s.text}>{event.notes}</Text>}</View>) : <Text style={s.muted}>No review actions yet.</Text>}</Card>;
}
export function AdminWorkspace() {
  const { profile, signOut } = useProfile();
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [pharmacyLoadError, setPharmacyLoadError] = useState('');
  const [medicineLoadError, setMedicineLoadError] = useState('');
  const [pharmacistLoadError, setPharmacistLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [confirmation, setConfirmation] = useState<{ title: string; body: string; run: () => Promise<void> } | null>(null);
  const [tab, setTab] = useState<Tab>('dashboard');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [medicineId, setMedicineId] = useState<string | null>(null);
  const [pharmacies, setPharmacies] = useState<Pharmacy[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [pharmacists, setPharmacists] = useState<AdminPharmacist[]>([]);
  const [verificationNotes, setVerificationNotes] = useState<Record<number, string>>({});
  const [statusFilter, setStatusFilter] = useState<Status>('Pending');
  const [catalogFilter, setCatalogFilter] = useState<MedicineReviewStatus>('Pending');
  const [search, setSearch] = useState('');
  const [notes, setNotes] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const wide = useWindowDimensions().width >= 760;
  const { tab: routeTab } = useLocalSearchParams<{ tab?: string }>();
  useEffect(() => {
    const next: Tab = routeTab === 'pharmacies' || routeTab === 'catalog' || routeTab === 'pharmacists' || routeTab === 'riders' || routeTab === 'profile' ? routeTab : 'dashboard';
    setTab(next); setDetailId(null); setMedicineId(null); setSearch(''); setNotice(''); setNotes('');
  }, [routeTab]);
  const detail = pharmacies.find(p => p.id === detailId);
  const medicine = medicines.find(m => m.id === medicineId);
  const pendingMedCount = medicines.filter(m => m.status === 'Pending').length;
  const filteredPharmacies = useMemo(() => pharmacies.filter(p => p.status === statusFilter && `${p.name} ${p.address}`.toLowerCase().includes(search.toLowerCase())), [pharmacies, search, statusFilter]);
  const filteredMedicines = useMemo(() => medicines.filter(m => m.status === catalogFilter && `${m.name} ${m.pharmacy}`.toLowerCase().includes(search.toLowerCase())), [medicines, search, catalogFilter]);
  const filteredPharmacists = useMemo(() => pharmacists.filter(member => `${member.name} ${member.email} ${member.pharmacy}`.toLowerCase().includes(search.toLowerCase())), [pharmacists, search]);
  const pharmacyCounts = reviewCounts(pharmacies);
  const medicineCounts = reviewCounts(medicines);
  function move(next: Tab) { setNotice(''); setNotes(''); setTab(next); setDetailId(null); setMedicineId(null); setSearch(''); router.setParams({ tab: next }); }
  function selectPharmacy(p: Pharmacy) { setNotice(''); setDetailId(p.id); setNotes(p.notes || ''); const pin = p.submitted_point ?? p.point; setLatitude(pin ? String(pin.lat) : ''); setLongitude(pin ? String(pin.lon) : ''); }
  useEffect(() => {
    let live = true;
    setLoading(true); setPharmacyLoadError(''); setMedicineLoadError(''); setPharmacistLoadError('');
    Promise.allSettled([api.adminPharmacies(), api.adminMedicines(), api.adminPharmacists()]).then(([pharmacyResult, medicineResult, pharmacistResult]) => {
      if (!live) return;
      if (pharmacyResult.status === 'fulfilled') setPharmacies(pharmacyResult.value.map(pharmacyRow));
      else setPharmacyLoadError(pharmacyResult.reason instanceof Error ? pharmacyResult.reason.message : 'Could not load pharmacy applications.');
      if (medicineResult.status === 'fulfilled') setMedicines(medicineResult.value.map(medicineRow));
      else setMedicineLoadError(medicineResult.reason instanceof Error ? medicineResult.reason.message : 'Could not load medicine submissions.');
      if (pharmacistResult.status === 'fulfilled') setPharmacists(pharmacistResult.value);
      else setPharmacistLoadError(pharmacistResult.reason instanceof Error ? pharmacistResult.reason.message : 'Could not load pharmacist memberships.');
    })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [refreshKey]);
  const activity = [...pharmacies.flatMap(p => p.history.map(event => ({ ...event, name: p.name }))), ...medicines.flatMap(m => m.history.map(event => ({ ...event, name: m.name })))].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10);
  function failure(error: unknown) {
    setNotice(error instanceof Error ? error.message : 'The action could not be saved.');
    if (error instanceof ApiError && error.status === 409) { setDetailId(null); setMedicineId(null); setRefreshKey(v => v + 1); }
  }
  async function openDocument(document: AdminDocument) {
    if (Platform.OS !== 'web') { setNotice('Open the staff web portal to download supporting documents.'); return; }
    setBusy(true);
    try {
      const blob = await api.adminDocument(document.id);
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url; link.download = document.name; window.document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) { failure(error); } finally { setBusy(false); }
  }
  function updatePharmacy(status: 'Needs Info' | 'Approved' | 'Rejected') {
    if (!detail || busy) return;
    try {
      reviewRecord(detail, status, notes);
      setConfirmation({ title: `${status === 'Approved' ? 'Approve' : status === 'Rejected' ? 'Reject' : 'Request information for'} pharmacy?`, body: 'Final decisions cannot be changed. Your notes will be saved to review history.', run: async () => {
        const updated = pharmacyRow(await api.adminReviewPharmacy(detail.id, { status, notes, version: detail.version }));
        setPharmacies(prev => prev.map(p => p.id === detail.id ? updated : p));
        setDetailId(null); setStatusFilter(status); setNotice(`${detail.name}: ${status}. Decision saved.`);
      } });
    } catch (error) { failure(error); }
  }
  async function savePharmacyLocation() {
    if (!detail || busy) return;
    const lat = Number(latitude), lon = Number(longitude);
    if (!latitude.trim() || !longitude.trim() || !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) { setNotice('Enter a valid latitude and longitude.'); return; }
    setBusy(true);
    try { const updated = pharmacyRow(await api.adminSetPharmacyLocation(detail.id, { latitude: lat, longitude: lon })); setPharmacies(prev => prev.map(p => p.id === detail.id ? updated : p)); setNotice('Verified pharmacy map location saved.'); }
    catch (error) { failure(error); } finally { setBusy(false); }
  }
  function removePharmacy() {
    if (!detail || busy) return;
    const target = detail;
    setConfirmation({ title: 'Remove pharmacy?', body: `${target.name} will be removed from the customer catalog and admin list. Its history and order records will be retained.`, run: async () => {
      await api.adminRemovePharmacy(target.id, target.version);
      setPharmacies(prev => prev.filter(p => p.id !== target.id));
      setMedicines(prev => prev.filter(m => m.pharmacy_id !== target.id));
      setDetailId(null); setNotice(`${target.name} removed.`);
    } });
  }
  function updateMedicine(status: 'Approved' | 'Rejected') {
    if (!medicine || busy) return;
    try {
      reviewRecord(medicine, status, notes);
      setConfirmation({ title: `${status === 'Approved' ? 'Approve' : 'Reject'} medicine?`, body: 'This decision is final. Stock and prices are managed separately.', run: async () => {
        const updated = medicineRow(await api.adminReviewMedicine(medicine.id, { status, notes, version: medicine.version }));
        setMedicines(prev => prev.map(m => m.id === medicine.id ? updated : m));
        setMedicineId(null); setCatalogFilter(status); setNotice(`${medicine.name}: ${status}. Decision saved.`);
      } });
    } catch (error) { failure(error); }
  }
  function updatePharmacistVerification(member: AdminPharmacist, verified: boolean) {
    if (busy) return;
    const note = (verificationNotes[member.id] || '').trim();
    if (!note) { setNotice('Enter the credentials checked or the reason for revoking verification.'); return; }
    if (verified && note.length < 6) { setNotice('Record the credentials checked in at least 6 characters.'); return; }
    const label = member.name || member.email || 'This pharmacist';
    setConfirmation({
      title: verified ? 'Verify pharmacist credentials?' : 'Revoke pharmacist verification?',
      body: verified
        ? `Confirm that you checked ${label}'s identity and current pharmacist credentials. Verification allows this account to open private prescription files and record clinical decisions.`
        : `This will remove prescription review access for ${label}.`,
      run: async () => {
        const updated = await api.adminVerifyPharmacist(member.id, { verified, note });
        setPharmacists(prev => prev.map(row => row.id === member.id ? updated : row));
        setVerificationNotes(prev => ({ ...prev, [member.id]: '' }));
        setNotice(`${label}: pharmacist verification ${verified ? 'enabled' : 'revoked'}.`);
      },
    });
  }
  const back = () => { setDetailId(null); setMedicineId(null); setNotice(''); setNotes(''); };
  const title = detail ? 'Application details' : medicine ? 'Medicine request' : tab === 'dashboard' ? 'Dashboard' : tab === 'pharmacies' ? 'Pharmacy applications' : tab === 'catalog' ? 'Medicine submissions' : tab === 'pharmacists' ? 'Pharmacist verification' : 'Admin profile';
  const refresh = () => { if (!busy) setRefreshKey(value => value + 1); };
  const activeLoadError = tab === 'pharmacies' ? pharmacyLoadError : tab === 'catalog' ? medicineLoadError : tab === 'pharmacists' ? pharmacistLoadError : tab === 'dashboard' ? [pharmacyLoadError, medicineLoadError].filter(Boolean).join(' ') : '';
  const recordsUnavailable = (tab === 'pharmacies' && !!pharmacyLoadError) || (tab === 'catalog' && !!medicineLoadError) || (tab === 'pharmacists' && !!pharmacistLoadError);
  if (tab === 'riders') return <Page sectionGap={20}><View style={s.between}><Text accessibilityRole="header" style={s.title}>Rider applications</Text><TextLink title="Refresh" icon="refresh" onPress={refresh} /></View><AdminRiders refreshKey={refreshKey} /></Page>;
  return <>
    <Page scrollKey={`admin-${detail?.id ?? medicine?.id ?? tab}`}>
      <View style={[s.between, { alignItems: 'flex-start' }]}>
        <View style={{ flex: 1, minWidth: 200, gap: 8 }}>{detail || medicine ? <Back title={title} onBack={back} /> : <><Text accessibilityRole="header" style={s.title}>{title}</Text></>}</View>
        <TextLink title={loading ? 'Refreshing...' : 'Refresh'} icon="refresh" onPress={() => { if (!loading) refresh(); }} />
      </View>
      {!!notice && <Card><View style={a.row}><Icon name="alert" size={22} /><Text accessibilityRole="alert" style={[s.text, { flex: 1 }]}>{notice}</Text></View></Card>}
      {loading && <View style={a.row}><ActivityIndicator accessibilityLabel="Loading administration records" color={colors.teal} /><Text style={s.muted}>Loading records...</Text></View>}
      {!!activeLoadError && <Card><Text accessibilityRole="alert" style={[s.text, { color: colors.danger }]}>{activeLoadError}</Text><Button title="Try again" secondary onPress={refresh} /></Card>}
      {busy && !confirmation && <Text accessibilityRole="alert" style={s.muted}>Saving or downloading...</Text>}
      {!loading && !recordsUnavailable && <>
        {tab === 'dashboard' && !detail && !medicine && <>
          <Card><View style={a.row}><IconTile name="profile" /><View style={a.stack}><Text style={s.heading}>Welcome, {profile?.fullName || 'Administrator'}</Text></View></View></Card>
          <View style={{ gap: 16 }}><View style={a.grid}>
            {([
              { label: 'Pending pharmacies', value: pharmacyCounts.pending, icon: 'pharmacy', onPress: () => { move('pharmacies'); setStatusFilter('Pending'); } },
              { label: 'Approved pharmacies', value: pharmacyCounts.approved, icon: 'pharmacy', onPress: () => { move('pharmacies'); setStatusFilter('Approved'); } },
              { label: 'Pending medicines', value: pendingMedCount, icon: 'medicine', onPress: () => { move('catalog'); setCatalogFilter('Pending'); } },
              { label: 'Approved medicines', value: medicineCounts.approved, icon: 'medicine', onPress: () => { move('catalog'); setCatalogFilter('Approved'); } },
              { label: 'Pharmacists to verify', value: pharmacists.filter(m => !m.verified_pharmacist && m.active && m.pharmacy_status === 'Approved').length, icon: 'profile', onPress: () => move('pharmacists') },
            ] as { label: string; value: number; icon: IconName; onPress: () => void }[]).map(stat => <View key={stat.label} style={{ flexBasis: wide ? '22%' : '44%', flexGrow: 1 }}><Pressable accessibilityRole="link" accessibilityLabel={`${stat.label}: ${stat.value}`} onPress={stat.onPress} style={({ pressed }) => [s.card, { opacity: pressed ? 0.75 : 1 }]}><Icon name={stat.icon} size={24} /><Text style={[s.title, { fontSize: 28, lineHeight: 36 }]}>{stat.value}</Text><Text style={s.muted}>{stat.label}</Text></Pressable></View>)}
          </View></View>
          <Card><Text style={s.heading}>Recent activity</Text>{activity.length ? activity.map(event => <View key={event.id} style={{ gap: 6, paddingBottom: 16, borderBottomWidth: 1, borderColor: colors.line }}><View style={s.between}><Text style={[s.text, { flexShrink: 1, fontWeight: '600' }]}>{event.name}</Text><StatusBadge status={event.status} /></View><Text style={s.muted}>{event.actor_email}</Text><Text style={s.caption}>{new Date(event.created_at).toLocaleString('en-PH')}</Text></View>) : <Text style={s.muted}>No review actions yet.</Text>}</Card>
        </>}
        {tab === 'pharmacies' && !detail && <>
        <View style={{ gap: 16 }}><RecordSearch value={search} onChange={setSearch} placeholder="Search pharmacy or location" /><Filters values={['Draft', 'Pending', 'Needs Info', 'Approved', 'Rejected'] as const} selected={statusFilter} onChange={setStatusFilter} /><Text style={s.muted}>{filteredPharmacies.length} applications</Text></View>
          {filteredPharmacies.map(p => <Card key={p.id}><View style={[a.row, { alignItems: 'flex-start' }]}><IconTile name="pharmacy" /><View style={a.stack}><View style={s.between}><Text style={[s.heading, { flexShrink: 1 }]}>{p.name}</Text><StatusBadge status={p.status} /></View><Text style={s.muted}>{p.address}</Text><Text style={s.caption}>Submitted {p.date}</Text></View></View><Button title={p.status === 'Pending' || p.status === 'Needs Info' ? 'Review application' : 'View application'} secondary onPress={() => selectPharmacy(p)} /></Card>)}
          {!filteredPharmacies.length && <Card><IconTile name="pharmacy" /><Text style={s.heading}>No applications found</Text><Text style={s.muted}>{search ? 'Try another pharmacy name or location.' : 'Try another status.'}</Text></Card>}
        </>}
        {detail && <>
          <Card><View style={[a.row, { alignItems: 'flex-start' }]}><IconTile name="pharmacy" /><View style={a.stack}><Text style={s.heading}>{detail.name}</Text><Text style={s.muted}>{detail.address}</Text><Text style={s.caption}>Submitted {detail.date}</Text></View><StatusBadge status={detail.status} /></View></Card>
          <Card><Text style={s.heading}>Pharmacy information</Text>{[['Application ID', detail.id], ['Applicant', detail.applicant], ['Email', detail.email], ['Contact numbers', detail.contact_numbers?.join(', ') || detail.phone || 'Not provided'], ['Opening hours', detail.hours || 'Not provided']].map(([label, value]) => <DetailRow key={label} label={label} value={value} />)}</Card>
          <Card><Text style={s.heading}>Map location</Text><Text style={s.muted}>{detail.point ? 'A verified pin is shown to customers.' : 'Verify the submitted pin against the branch address before publishing it.'}</Text>{detail.submitted_point && <AreaMap area={detail.address} point={detail.submitted_point} caption={detail.point ? 'Verified branch pin' : 'Submitted branch pin'} />}<View style={a.row}><View style={{ flex: 1 }}><CheckoutField label="Latitude" value={latitude} onChangeText={setLatitude} keyboardType="decimal-pad" editable={!busy} /></View><View style={{ flex: 1 }}><CheckoutField label="Longitude" value={longitude} onChangeText={setLongitude} keyboardType="decimal-pad" editable={!busy} /></View></View><Button title={detail.point ? 'Update verified pin' : 'Verify map pin'} secondary icon="map-pin" disabled={busy} onPress={() => void savePharmacyLocation()} /></Card>
          <Card><Text style={s.heading}>Supporting documents</Text>{detail.documents.map(document => <View key={document.id} style={[s.between, { paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.line }]}><View style={[a.row, { flex: 1 }]}><Icon name="prescription" size={22} color={colors.muted} /><Text style={[s.text, { flex: 1 }]}>{document.name}</Text></View><Button title="Download" secondary disabled={busy} onPress={() => void openDocument(document)} /></View>)}{!detail.documents.length && <Text style={s.muted}>No documents attached.</Text>}<Text style={s.muted}>Review the FDA license, business permit, and pharmacist credentials before approval.</Text></Card>
          {['Pending', 'Needs Info'].includes(detail.status) ? <Card><Text style={s.heading}>Review application</Text><CheckoutField label="Review notes" multiline value={notes} onChangeText={setNotes} maxLength={1000} editable={!busy} style={{ minHeight: 120 }} placeholder="Enter findings or information needed" /><Text style={s.muted}>A reason is required for rejection or information requests.</Text><Button title="Approve pharmacy" icon="pharmacy" disabled={busy} onPress={() => updatePharmacy('Approved')} /><View style={s.row}><View style={{ flex: 1, minWidth: 130 }}><Button title="Request information" secondary disabled={busy} onPress={() => updatePharmacy('Needs Info')} /></View><View style={{ flex: 1, minWidth: 130 }}><Button title="Reject application" secondary disabled={busy} onPress={() => updatePharmacy('Rejected')} /></View></View></Card> : null}
          <Card><Button title="Remove pharmacy" secondary disabled={busy} onPress={removePharmacy} /></Card>
          <History events={detail.history} />
        </>}
        {tab === 'catalog' && !medicine && <>
          <View style={{ gap: 16 }}><RecordSearch value={search} onChange={setSearch} placeholder="Search medicine or pharmacy" /><Filters values={['Pending', 'Approved', 'Rejected'] as const} selected={catalogFilter} onChange={setCatalogFilter} /><Text style={s.muted}>{filteredMedicines.length} submissions</Text></View>
          {filteredMedicines.map(m => <Card key={m.id}><View style={[a.row, { alignItems: 'flex-start' }]}><IconTile name="medicine" /><View style={a.stack}><View style={s.between}><Text style={[s.heading, { flexShrink: 1 }]}>{m.name}</Text><StatusBadge status={m.status} /></View><Text style={s.text}>{m.description}</Text><Text style={s.muted}>{m.pharmacy}</Text><Text style={s.caption}>Submitted {m.date}</Text></View></View><Button title={m.status === 'Pending' ? 'Review request' : 'View medicine'} secondary onPress={() => { setMedicineId(m.id); setNotes(m.notes || ''); setNotice(''); }} /></Card>)}
          {!filteredMedicines.length && <Card><IconTile name="medicine" /><Text style={s.heading}>No medicine submissions</Text><Text style={s.muted}>{search ? 'Try another medicine or pharmacy name.' : 'Pharmacy submissions will appear here for review.'}</Text></Card>}
        </>}
        {tab === 'pharmacists' && <>
          <Card><Text style={s.heading}>Review access</Text><Text style={s.muted}>Check the pharmacist’s identity and current credentials before enabling access to prescription files. Branch credentials are available under Pharmacy applications.</Text></Card>
          <View style={{ gap: 12 }}><RecordSearch value={search} onChange={setSearch} placeholder="Search pharmacist or pharmacy" /><Text style={s.muted}>{filteredPharmacists.length} pharmacist memberships</Text></View>
          {filteredPharmacists.map(member => {
            const eligible = member.active && member.pharmacy_status === 'Approved';
            const canChangeAccess = member.verified_pharmacist || eligible;
            const note = verificationNotes[member.id] || '';
            return <Card key={member.id}>
              <View style={[s.between, { alignItems: 'flex-start' }]}>
                <View style={{ flex: 1, gap: 6 }}><Text style={s.heading}>{member.name || member.email || `Pharmacist #${member.id}`}</Text><Text style={s.muted}>{member.email}</Text></View>
                <Badge text={member.verified_pharmacist ? 'Verified' : 'Needs verification'} warning={!member.verified_pharmacist} />
              </View>
              <DetailRow label="Pharmacy" value={member.pharmacy || 'Unknown'} />
              <DetailRow label="Branch status" value={member.pharmacy_status} />
              {!eligible && !member.verified_pharmacist && <Text style={[s.muted, { color: colors.danger }]}>An active membership at an approved pharmacy is required before verification.</Text>}
              <CheckoutField label={member.verified_pharmacist ? 'Reason for revoking' : 'Credentials checked'} value={note} onChangeText={value => setVerificationNotes(prev => ({ ...prev, [member.id]: value }))} maxLength={1000} editable={!busy} placeholder={member.verified_pharmacist ? 'Enter why review access should be revoked' : 'For example: identity and pharmacist registration checked'} />
              <Button title={member.verified_pharmacist ? 'Revoke review access' : 'Verify pharmacist'} secondary={member.verified_pharmacist} disabled={busy || !canChangeAccess || !note.trim() || (!member.verified_pharmacist && note.trim().length < 6)} onPress={() => updatePharmacistVerification(member, !member.verified_pharmacist)} />
            </Card>;
          })}
          {!filteredPharmacists.length && <Card><Text style={s.heading}>{pharmacists.length ? 'No pharmacists match this search' : 'No pharmacist memberships found'}</Text><Text style={s.muted}>{pharmacists.length ? 'Try a different pharmacist or pharmacy name.' : 'Accepted pharmacist invitations will appear here.'}</Text></Card>}
        </>}
        {medicine && <>
          <Card><View style={s.between}><Text style={[s.heading, { flexShrink: 1 }]}>{medicine.name}</Text><StatusBadge status={medicine.status} /></View>{[['Strength / form', medicine.description], ['Generic', medicine.generic || 'Not supplied'], ['Classification', medicine.prescription === false ? 'OTC' : 'Prescription required'], ['Unit', medicine.unit || 'unit'], ['Pharmacy', medicine.pharmacy], ['Submitted', medicine.date], ['Request ID', medicine.id]].map(([label, value]) => <DetailRow key={label} label={label} value={value} />)}<Text style={s.muted}>Verify product and regulatory information before approval. Catalog approval does not set stock or prices.</Text></Card>
          {medicine.status === 'Pending' ? <Card><Text style={s.heading}>Review medicine</Text><CheckoutField label="Review notes" multiline value={notes} onChangeText={setNotes} maxLength={1000} editable={!busy} style={{ minHeight: 120 }} placeholder="Enter your review findings" /><Text style={s.muted}>A reason is required for rejection.</Text><Button title="Approve medicine" icon="medicine" disabled={busy} onPress={() => updateMedicine('Approved')} /><Button title="Reject request" secondary disabled={busy} onPress={() => updateMedicine('Rejected')} /></Card> : null}
          <History events={medicine.history} />
        </>}
        {tab === 'profile' && <>
          <Card><View style={a.row}><View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: colors.pale, alignItems: 'center', justifyContent: 'center' }}><Icon name="profile" size={30} /></View><View style={a.stack}><Text style={s.heading}>{profile?.fullName || 'Administrator'}</Text><Text style={s.muted}>{profile?.email}</Text></View></View><Badge text="Admin" /><Button title="Sign out" danger disabled={busy} onPress={async () => { await signOut(); router.replace('/'); }} /></Card>
          <ProfileLinks />
        </>}
      </>}
    </Page>
    <Modal visible={!!confirmation} transparent animationType="fade" onRequestClose={() => { if (!busy) setConfirmation(null); }}>
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: '#162A2480', padding: 20 }}><View accessibilityViewIsModal style={{ width: '100%', maxWidth: 460, alignSelf: 'center' }}><Card><Text accessibilityRole="header" style={s.heading}>{confirmation?.title}</Text><Text style={s.text}>{confirmation?.body}</Text><Button title={busy ? 'Saving...' : 'Confirm decision'} disabled={busy} onPress={async () => { if (busy || !confirmation) return; setBusy(true); try { await confirmation.run(); setConfirmation(null); } catch (error) { failure(error); setConfirmation(null); } finally { setBusy(false); } }} /><Button title="Cancel" secondary disabled={busy} onPress={() => setConfirmation(null)} /></Card></View></View>
    </Modal>
  </>;
}
