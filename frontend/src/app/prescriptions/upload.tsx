import { router } from 'expo-router';
import { usePrescriptions } from '../../state/prescriptions';
import { useProfile } from '../../state/profile';
import { Page, Back, Card, Button, Text, s } from '../../components/ui';
import { PrescriptionPicker } from '../../components/prescription-file';
export default function UploadPrescription() {
  const { create } = usePrescriptions();
  const { profile } = useProfile();
  const returnTo = '/prescriptions/upload';
  return <Page><Back title="Upload prescription" />{profile ? <Card><PrescriptionPicker onPick={file => { const result = create(file); if (result.ok) router.replace({ pathname: '/prescriptions/[id]', params: { id: result.record.id } }); }} /></Card> : <Card><Text style={s.heading}>Sign in to submit a prescription</Text><Text style={s.muted}>Your prescription file is private to your account and will be sent to the pharmacy you choose.</Text><Button title="Sign in" onPress={() => router.push({ pathname: '/account/sign-in', params: { returnTo } })} /></Card>}</Page>;
}
