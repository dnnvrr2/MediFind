import { Linking } from 'react-native';
import { router } from 'expo-router';
import { Back, Badge, Button, Card, Page, Text, TextLink, s } from './ui';

const supportEmail = process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim() || '';
const supportPhone = process.env.EXPO_PUBLIC_SUPPORT_PHONE?.trim() || '';

const information = {
  help: {
    title: 'Help',
    sections: [
      ['Search and availability', 'Search by medicine name or generic, then confirm the strength and form. Choose Cagayan de Oro or a listed location to compare participating pharmacies. Prices and stock come from pharmacy records and may change; confirm with the branch before travelling.'],
      ['Prescription requests', 'Sign in and upload a JPG, PNG, or PDF file up to 10 MB. Choose the requested medicine and pharmacy. A pharmacist reviews the prescription; prescription offers appear only after approval for your account and that branch. MediFind does not diagnose or prescribe.'],
      ['Orders and payment', 'An order is a request until the pharmacy accepts it. You can cancel while it is awaiting confirmation. For changes after acceptance, contact the pharmacy. This build accepts cash at pickup or delivery; online payment is unavailable.'],
      ['Order and prescription updates', 'The Updates page shows recorded order and prescription status changes. It refreshes while the app is open. Push notifications, SMS, and email alerts are not available in this build.'],
      ['Accounts and partner applications', 'Use Forgot password on the sign-in screen if you cannot access your account. Pharmacy and rider applications require administrator review. Pharmacies can update stock manually or by CSV; automatic POS syncing is not available.'],
    ],
  },
  privacy: {
    title: 'Privacy information',
    sections: [
      ['Operator and contact', 'MediFind is the operator named for this project build. For support or privacy requests, use the contact options below.'],
      ['Information used', 'MediFind processes account name, email, and mobile number; pharmacy and rider application details; order items, recipient details, and delivery address; prescription files and requested medicines; and delivery proof or issue photos when provided. These details are used to operate accounts, route and fulfill orders, review prescriptions, administer partner accounts, and resolve service issues.'],
      ['Who receives information', 'When you submit an order or prescription, the selected pharmacy receives the details needed to review and fulfill it. An assigned rider receives delivery contact and address details, but not prescription contents. Authorized pharmacy staff and administrators can access records needed for their duties.'],
      ['Storage and protection', 'Prescription details, review information, and uploaded prescription files are encrypted before storage and accessed through authenticated endpoints. Other account and order records are stored by the connected MediFind service. Your cart is stored locally on your device; the selected browsing area stays in app memory and, on web, the current browser session.'],
      ['Location and maps', 'Location permission is requested only when you choose to use your location; the app does not track location in the background. Address lookup sends the selected query or coordinates to Photon. Map requests go to OpenStreetMap and may include your IP address and the address or map area you open. The app shows approximate map locations, not live rider tracking.'],
      ['Your privacy requests', 'You may ask to access or correct your information, or request deletion or restriction where applicable. Some order, pharmacy, or prescription records may need to be kept for legal, pharmacy, accounting, or dispute requirements. This build has no self-service account or file deletion control; contact MediFind using the email or phone number above.'],
      ['Proposed retention schedule', 'For team review only: keep account details while the account is active, then remove or de-identify them within 30 days of a verified closure request unless linked records must be retained. Proposed periods are 30 days for unsubmitted prescription drafts after last activity; 2 years after final disposition for prescription and review records, subject to pharmacy record rules; 5 years for records legally treated as accounting records; and 12 months for routine security logs and in-app notifications. Other order and delivery data should be kept only as long as needed to fulfill the service or resolve a dispute. Retain records longer only where a specific legal, accounting, pharmacy, security, or active dispute requirement applies. These periods are proposals, are not yet implemented as automatic deletion, and require operator and pharmacy review before they become policy.'],
    ],
  },
  terms: {
    title: 'Terms information',
    sections: [
      ['Proposed terms for review', 'Operator: MediFind. Support contact: see the contact options below. Review version: 25 November 2026. These proposed terms are not effective until the operator approves them and publishes an effective date.'],
      ['Service and coverage', 'The current project service area is Cagayan de Oro City. Listings are available only for participating pharmacies and supported delivery areas. Pharmacies provide their prices, stock counts, opening hours, and acceptance decisions. Availability can change; confirm with the pharmacy before travelling.'],
      ['Prescription medicines', 'A valid prescription and pharmacist review are required for prescription medicines. The pharmacist may approve, partially approve, reject, or request a clearer file. MediFind is a search and ordering tool and does not provide diagnosis, treatment, or emergency care.'],
      ['Orders and cancellation', 'Submitting an order does not guarantee acceptance or reserve stock. The pharmacy must accept the order. In this build, customers can cancel while an order is awaiting pharmacy confirmation. After acceptance, ask the pharmacy whether it can change or cancel the order.'],
      ['Payment, returns, and refunds', 'This build does not process online payments. Payment is cash at pickup or delivery. Proposed rule: contact the selected pharmacy about returns, refunds, or a cash payment dispute; the pharmacy handles any refund under its policy and applicable requirements. Contact MediFind for account or app issues.'],
      ['Service issues and disputes', 'Proposed route: contact the selected pharmacy first about stock, price, dispensing, or fulfillment. Contact MediFind using the options below about account access, app behavior, or privacy requests. The final escalation process and effective date still require operator approval.'],
    ],
  },
} as const;

export function SupportContact() {
  return <Card>
    <Text style={s.heading}>Contact MediFind</Text>
    {supportEmail ? <Button title={`Email ${supportEmail}`} secondary onPress={() => { void Linking.openURL(`mailto:${supportEmail}`); }} /> : null}
    {supportPhone ? <Button title={`Call ${supportPhone}`} secondary onPress={() => { void Linking.openURL(`tel:${supportPhone}`); }} /> : null}
    {!supportEmail && !supportPhone && <Text style={s.muted}>Support contact is not configured in this build.</Text>}
  </Card>;
}

export function PublicInformation({ page }: { page: keyof typeof information }) {
  const content = information[page];
  const isPolicyProposal = page !== 'help';
  return <Page>
    <Back title={content.title} />
    {isPolicyProposal && <Card><Badge text="Proposed for review" neutral /><Text style={s.muted}>Review with the MediFind operator and pharmacy partners before public release.</Text></Card>}
    {content.sections.map(([title, body]) => <Card key={title}><Text style={s.heading}>{title}</Text><Text style={s.text}>{body}</Text></Card>)}
    {(page === 'help' || page === 'privacy' || page === 'terms') && <SupportContact />}
    {page === 'privacy' && <TextLink title="Data privacy rights from the Philippine National Privacy Commission" onPress={() => { void Linking.openURL('https://privacy.gov.ph/data-subject-rights/'); }} />}
    {page === 'help' && <Button title="Browse medicines" secondary onPress={() => router.push('/search')} />}
  </Page>;
}
