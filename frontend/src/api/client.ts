import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as FileSystem from 'expo-file-system/legacy';

export type ApiCustomer = { id: number; email: string; full_name: string; first_name?: string; last_name?: string; phone: string; profile_photo_url?: string | null; is_staff?: boolean; pharmacy_status?: string | null; is_rider?: boolean };
export type ApiSession = { customer: ApiCustomer; access: string; refresh: string };
export type AdminEvent = { id: number; actor_email: string; previous_status: string; status: string; notes: string; created_at: string };
export type AdminDocument = { id: number; kind: string; name: string; created_at: string; file_name?: string };
export type AdminPharmacy = { id: string; name: string; address: string; applicant: string; email: string; phone: string; status: 'Draft' | 'Pending' | 'Needs Info' | 'Approved' | 'Rejected'; notes: string; version: number; created_at: string; documents: AdminDocument[]; history: AdminEvent[]; contact_numbers?: string[]; opening_schedule?: import('../domain/pharmacy-schedule').OpeningDay[]; hours?: string; point?: { lat: number; lon: number } | null; submitted_point?: { lat: number; lon: number } | null };
export type AdminMedicine = { id: string; name: string; description: string; generic?: string; strength?: string; form?: string; unit?: string; prescription?: boolean; pharmacy: string; pharmacy_id: string; status: 'Pending' | 'Approved' | 'Rejected'; notes: string; version: number; created_at: string; history: AdminEvent[] };
export type AdminPharmacist = { id: number; email: string; name: string; role: 'pharmacist'; verified_pharmacist: boolean; active: boolean; pharmacy_id: string; pharmacy: string; pharmacy_status: string };
export type PharmacyApplication = Omit<AdminPharmacy, 'status' | 'created_at'> & { status: AdminPharmacy['status'] | 'Draft'; hours: string; is_open: boolean; accepts_orders: boolean; point?: { lat: number; lon: number } | null };
export type PharmacyInvitation = { id: string; pharmacy: string; email: string; role: 'staff' | 'pharmacist'; status: string; expires_at: string; acceptance_code?: string; requires_renewal?: boolean };
export type PharmacySession = { application: PharmacyApplication | null; role: 'owner' | 'pharmacist' | 'staff' | null; can_review: boolean };
export type PharmacyMedicine = AdminMedicine & { catalog_id: string; generic: string; strength: string; form: string; unit: string; prescription: boolean; inventory: null | { price: string; stock: number; reserved: number; low_stock: number; available: boolean; version: number } };
export type PharmacyPrescription = { id: number; reference: string; customer: string; status: string; requested: { medicineId: string; quantity: number; name?: string; strength?: string; form?: string; unit?: string }[]; approved: { medicineId: string; quantity: number }[]; note: string; version: number; revision: number; file_name: string; reviewer: string; reviewed_at: string | null };
export type PharmacyOrderRecord = { id: number; version: number; reservation: string; data: import('../domain/orders').Order; rider: null | { id: string; name: string; status: string } };
export type PharmacyActivity = { id: number; action: string; target: string; note: string; actor: string; created_at: string };
export type CustomerNotification = { id: number; kind: 'order' | 'prescription'; reference: string; status: string; title: string; message: string; created_at: string; read_at: string | null };
export type PublicCatalog = { medicines: import('../data/catalog').Medicine[]; pharmacies: import('../data/catalog').Pharmacy[]; offers: import('../data/catalog').Offer[] };
export type StockImportHistory = { id: string; filename: string; rows: number; at: string; actor: string };
export type StockSettings = { method: 'manual' | 'csv'; column_mapping: Record<string, string>; version: number; can_configure: boolean; last_import: StockImportHistory | null; history: StockImportHistory[] };
export type StockCsvUpload = { id: string; filename: string; headers: string[]; sample: Record<string, string>[]; row_count: number; expires_at: string };
export type StockCsvRow = { row: number; medicine: string; error?: string; old_stock?: number | null; stock?: number; reserved?: number; available_stock?: number; old_price?: string | null; price?: string; low_stock?: number; available?: boolean };
export type StockCsvPreview = { id: string; filename: string; version: number; row_count: number; valid_count: number; error_count: number; rows: StockCsvRow[]; expires_at: string };
export type UploadFile = { uri: string; name: string; mimeType: string };
async function appendUpload(body: FormData, key: string, file: UploadFile) {
  if (Platform.OS === 'web') body.append(key, await (await fetch(file.uri)).blob(), file.name);
  else body.append(key, { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob);
}
export type RiderApplicationInput = { full_name: string; phone: string; vehicle: string; plate_number: string; service_area: string };
export type RiderApplication = RiderApplicationInput & { id: number; email: string; status: 'Pending' | 'Approved' | 'Rejected'; notes: string; version: number; submitted_at: string; reviewed_at: string | null; history: { id: number; status: string; notes: string; created_at: string }[] };
export type RiderApplicationSession = { application: RiderApplication | null; approved: boolean };
export type Rider = { id: number; email: string; full_name: string; phone: string; vehicle: string; available: boolean };
export type RiderDelivery = {
  id: string; order_reference: string; status: string; status_label: string; customer_name: string; customer_phone: string;
  delivery_address: Record<string, string>; pharmacy_name: string; pharmacy_address: string; payment_method: string;
  amount_due: string; cash_collected: boolean; proof_uploaded: boolean; notes: string;
  events: { status: string; note: string; created_at: string }[]; created_at: string; updated_at: string;
};
let supabaseAccessToken = '';
let supabaseRefreshToken = '';
let sessionVersion = 0;
let supabaseRefreshFlight: { version: number; promise: Promise<boolean> } | null = null;
const sessionListeners = new Set<() => void>();
export function onSessionCleared(listener: () => void) { sessionListeners.add(listener); return () => { sessionListeners.delete(listener); }; }
export const sessionGeneration = () => sessionVersion;
let storageWrites = Promise.resolve();
const SUPABASE_REFRESH_KEY = 'medifind.supabase.refresh';

async function writeSupabaseRefresh(value: string) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') value ? window.sessionStorage.setItem(SUPABASE_REFRESH_KEY, value) : window.sessionStorage.removeItem(SUPABASE_REFRESH_KEY);
  } else if (value) await SecureStore.setItemAsync(SUPABASE_REFRESH_KEY, value);
  else await SecureStore.deleteItemAsync(SUPABASE_REFRESH_KEY);
}
function saveSupabaseRefresh(value: string) {
  storageWrites = storageWrites.catch(() => undefined).then(() => writeSupabaseRefresh(value));
  return storageWrites;
}
async function readSupabaseRefresh() {
  if (Platform.OS === 'web') return typeof window !== 'undefined' ? window.sessionStorage.getItem(SUPABASE_REFRESH_KEY) || '' : '';
  return await SecureStore.getItemAsync(SUPABASE_REFRESH_KEY) || '';
}

const supabaseBase = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
export class ApiError extends Error { constructor(message: string, readonly status = 0) { super(message); } }

function detailMessage(body: unknown): string {
  if (body && typeof body === 'object') {
    const row = body as Record<string, unknown>;
    const value = row.detail ?? Object.values(row)[0];
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(String).join(' ');
  }
  return 'The service could not complete this request. Please try again.';
}

async function request<T>(path: string, init: RequestInit = {}, retry = true, responseType: 'json' | 'blob' = 'json'): Promise<T> {
  return requestSupabase<T>(path, init, retry, responseType);
}

async function fetchPublicCatalog(): Promise<PublicCatalog> {
  if (!supabaseBase || !supabasePublishableKey) {
    throw new ApiError('The Supabase catalog is not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
  }
  let response: Response;
  try {
    response = await fetch(`${supabaseBase}/functions/v1/medifind-public-catalog`, {
      headers: {
        apikey: supabasePublishableKey,
        Authorization: `Bearer ${supabasePublishableKey}`,
      },
    });
  } catch {
    throw new ApiError(`Can't reach the Supabase catalog at ${supabaseBase}. Check your connection.`);
  }
  if (!response.ok) {
    let body: unknown = null;
    try { body = await response.json(); } catch { /* response has no JSON body */ }
    throw new ApiError(detailMessage(body), response.status);
  }
  return await response.json() as PublicCatalog;
}

async function requestSupabase<T>(path: string, init: RequestInit = {}, retry = true, responseType: 'json' | 'blob' = 'json'): Promise<T> {
  if (!supabaseBase || !supabasePublishableKey) throw new ApiError('Supabase API configuration is missing.');
  const version = sessionVersion;
  const usedAccess = supabaseAccessToken;
  const headers = new Headers(init.headers);
  headers.set('apikey', supabasePublishableKey);
  if (usedAccess) headers.set('Authorization', `Bearer ${usedAccess}`);
  if (!(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${supabaseBase}/functions/v1/medifind-api?path=${encodeURIComponent(path)}`, { ...init, headers });
  } catch {
    throw new ApiError(`Can't reach the Supabase service at ${supabaseBase}. Check your connection.`);
  }
  if (version !== sessionVersion) throw new ApiError('The account changed. Please reopen this screen.');
  if (response.status === 401 && retry && supabaseRefreshToken) {
    if ((supabaseAccessToken !== usedAccess && !!supabaseAccessToken) || await renewSupabaseSession(version)) {
      return requestSupabase<T>(path, init, false, responseType);
    }
  }
  if (response.status === 401 && version === sessionVersion) await clearSession(version);
  if (!response.ok) {
    let body: unknown = null;
    try { body = await response.json(); } catch { /* response has no JSON body */ }
    throw new ApiError(detailMessage(body), response.status);
  }
  if (response.status === 204) return undefined as T;
  const result = responseType === 'blob' ? await response.blob() : await response.json();
  if (version !== sessionVersion) throw new ApiError('The account changed. Please reopen this screen.');
  return result as T;
}

async function uploadSupabaseFile<T>(
  path: string,
  file: UploadFile,
  options: { fieldName?: string; parameters?: Record<string, string> } = {},
  retry = true,
): Promise<T> {
  if (!supabaseBase || !supabasePublishableKey) throw new ApiError('Supabase API configuration is missing.');
  const fieldName = options.fieldName || 'file';
  if (Platform.OS === 'web') {
    const body = new FormData();
    if (options.parameters) {
      for (const [key, value] of Object.entries(options.parameters)) body.append(key, value);
    }
    await appendUpload(body, fieldName, file);
    return requestSupabase<T>(path, { method: 'POST', body });
  }

  const version = sessionVersion;
  const usedAccess = supabaseAccessToken;
  let response: FileSystem.FileSystemUploadResult;
  try {
    response = await FileSystem.uploadAsync(
      `${supabaseBase}/functions/v1/medifind-api?path=${encodeURIComponent(path)}`,
      file.uri,
      {
        httpMethod: 'POST',
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName,
        mimeType: file.mimeType,
        parameters: options.parameters,
        headers: {
          apikey: supabasePublishableKey,
          ...(usedAccess ? { Authorization: `Bearer ${usedAccess}` } : {}),
        },
      },
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn('MediFind native file upload failed', { path, reason });
    if (/permission|access denied|enoent|file not found|cannot read/i.test(reason)) {
      throw new ApiError('The selected file could not be read. Choose it again and retry.');
    }
    throw new ApiError(`Can't reach the Supabase upload service at ${supabaseBase}. Check your connection and try again.`);
  }

  if (version !== sessionVersion) throw new ApiError('The account changed. Please reopen this screen.');
  if (response.status === 401 && retry && supabaseRefreshToken) {
    if ((supabaseAccessToken !== usedAccess && !!supabaseAccessToken) || await renewSupabaseSession(version)) {
      return uploadSupabaseFile<T>(path, file, options, false);
    }
  }
  if (response.status === 401 && version === sessionVersion) await clearSession(version);

  let body: unknown = null;
  try { body = response.body ? JSON.parse(response.body) : null; }
  catch { body = response.body; }
  if (response.status < 200 || response.status >= 300) throw new ApiError(detailMessage(body), response.status);
  if (version !== sessionVersion) throw new ApiError('The account changed. Please reopen this screen.');
  return body as T;
}

async function legacyAuth<T>(payload: Record<string, unknown>): Promise<T> {
  if (!supabaseBase || !supabasePublishableKey) throw new ApiError('Supabase account service is not configured.');
  const response = await fetch(`${supabaseBase}/functions/v1/medifind-legacy-auth`, {
    method: 'POST',
    headers: { apikey: supabasePublishableKey, Authorization: `Bearer ${supabasePublishableKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    let body: unknown = null;
    try { body = await response.json(); } catch { /* response has no JSON body */ }
    throw new ApiError(detailMessage(body), response.status);
  }
  return await response.json() as T;
}

async function renewSupabaseSession(version: number): Promise<boolean> {
  if (version !== sessionVersion || !supabaseRefreshToken || !supabaseBase || !supabasePublishableKey) return false;
  if (supabaseRefreshFlight?.version === version) return supabaseRefreshFlight.promise;
  const token = supabaseRefreshToken;
  const promise = (async () => {
    let response: Response;
    try {
      response = await fetch(`${supabaseBase}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: supabasePublishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: token }),
      });
    } catch {
      throw new ApiError('Unable to reach the authentication service. Please reconnect and try again.');
    }
    if (version !== sessionVersion) return false;
    if (!response.ok) {
      if (response.status === 400 || response.status === 401) {
        supabaseAccessToken = ''; supabaseRefreshToken = '';
        await saveSupabaseRefresh('');
      }
      return false;
    }
    const session = await response.json() as { access_token: string; refresh_token?: string };
    if (version !== sessionVersion) return false;
    supabaseAccessToken = session.access_token;
    supabaseRefreshToken = session.refresh_token || token;
    await saveSupabaseRefresh(supabaseRefreshToken);
    return true;
  })();
  supabaseRefreshFlight = { version, promise };
  try { return await promise; } finally { if (supabaseRefreshFlight?.promise === promise) supabaseRefreshFlight = null; }
}

export async function setSession(session: Pick<ApiSession, 'access' | 'refresh'>) {
  const version = ++sessionVersion;
  supabaseAccessToken = session.access; supabaseRefreshToken = session.refresh;
  try { await saveSupabaseRefresh(supabaseRefreshToken); }
  catch (error) { if (version === sessionVersion) { try { await clearSession(version); } catch { /* Tokens and profile were cleared synchronously. */ } } throw error; }
  if (version !== sessionVersion) throw new ApiError('Another sign-in replaced this session.');
  return version;
}
export async function clearSession(expectedVersion?: number) {
  if (expectedVersion !== undefined && expectedVersion !== sessionVersion) return;
  sessionVersion++; supabaseAccessToken = ''; supabaseRefreshToken = '';
  sessionListeners.forEach(listener => listener());
  await saveSupabaseRefresh('');
}
export function hasSession() { return !!supabaseAccessToken; }
export function hasSupabaseSession() { return !!supabaseAccessToken; }
async function restoreSession() {
  const version = sessionVersion;
  const stored = await readSupabaseRefresh();
  if (version !== sessionVersion || !stored) return null;
  supabaseRefreshToken = stored;
  try {
    if (!await renewSupabaseSession(version)) return null;
  } catch {
    return null;
  }
  return api.me();
}
export const api = {
  pharmacyInvitations: (sent = false) => request<PharmacyInvitation[]>('/api/pharmacy/invitations/' + (sent ? '?scope=sent' : '')),
  pharmacyInvite: (email: string, role: 'staff' | 'pharmacist') => request<PharmacyInvitation>('/api/pharmacy/invitations/', { method: 'POST', body: JSON.stringify({ email, role }) }),
  pharmacyAcceptInvitation: (id: string, acceptance_code: string) => request(`/api/pharmacy/invitations/${id}/accept/`, { method: 'POST', body: JSON.stringify({ acceptance_code }) }),
  pharmacyCancelInvitation: (id: string) => request(`/api/pharmacy/invitations/${id}/cancel/`, { method: 'POST', body: '{}' }),
  publicCatalog: fetchPublicCatalog,
  customerCatalog: () => requestSupabase<PublicCatalog>('/api/customer/catalog/'),
  customerNotifications: () => requestSupabase<CustomerNotification[]>('/api/customer/notifications/'),
  markCustomerNotificationRead: (id: number) => requestSupabase<CustomerNotification>(`/api/customer/notifications/${id}/read/`, { method: 'POST', body: '{}' }),
  markAllCustomerNotificationsRead: () => requestSupabase<void>('/api/customer/notifications/read-all/', { method: 'POST', body: '{}' }),
  pharmacyMe: () => request<PharmacySession>('/api/pharmacy/me/'),
  pharmacyApplication: (payload: Record<string, unknown>, update = false) => request<PharmacyApplication>('/api/pharmacy/me/', { method: update ? 'PATCH' : 'POST', body: JSON.stringify(payload) }),
  pharmacyDocument: (id: number) => request<Blob>(`/api/pharmacy/documents/${id}/`, {}, true, 'blob'),
  pharmacySubmitApplication: () => request<PharmacyApplication>('/api/pharmacy/application/submit/', { method: 'POST', body: '{}' }),
  pharmacyUploadDocument: (kind: string, file: UploadFile) => uploadSupabaseFile<PharmacyApplication>('/api/pharmacy/documents/', file, { fieldName: 'file', parameters: { kind } }),
  pharmacySetOpen: (is_open: boolean) => request<PharmacyApplication>('/api/pharmacy/open/', { method: 'POST', body: JSON.stringify({ is_open }) }),
  pharmacySetAcceptsOrders: (accepts_orders: boolean) => request<PharmacyApplication>('/api/pharmacy/accept-orders/', { method: 'POST', body: JSON.stringify({ accepts_orders }) }),
  pharmacyMedicines: () => request<PharmacyMedicine[]>('/api/pharmacy/medicines/'),
  pharmacyMedicineRequest: (payload: Record<string, unknown>) => request<AdminMedicine>('/api/pharmacy/medicines/', { method: 'POST', body: JSON.stringify(payload) }),
  pharmacyInventory: (id: string, payload: Record<string, unknown>) => request(`/api/pharmacy/inventory/${encodeURIComponent(id)}/`, { method: 'POST', body: JSON.stringify(payload) }),
  pharmacyStockSettings: () => request<StockSettings>('/api/pharmacy/stock/settings/'),
  pharmacySaveStockSettings: (payload: { method: StockSettings['method']; version: number; column_mapping?: Record<string, string> }) => request<StockSettings>('/api/pharmacy/stock/settings/', { method: 'PATCH', body: JSON.stringify(payload) }),
  pharmacyStockTemplate: () => request<{ filename: string; content: string; count: number }>('/api/pharmacy/stock/template/'),
  pharmacyUploadStockCsv: (file: UploadFile) => uploadSupabaseFile<StockCsvUpload>('/api/pharmacy/stock/imports/', file, { fieldName: 'file' }),
  pharmacyPreviewStockCsv: (id: string, mapping: Record<string, string>) => request<StockCsvPreview>(`/api/pharmacy/stock/imports/${encodeURIComponent(id)}/preview/`, { method: 'POST', body: JSON.stringify({ mapping }) }),
  pharmacyConfirmStockCsv: (id: string, version: number) => request<{ imported: number; already_applied: boolean; settings: StockSettings }>(`/api/pharmacy/stock/imports/${encodeURIComponent(id)}/confirm/`, { method: 'POST', body: JSON.stringify({ version }) }),
  pharmacyPrescriptions: () => request<PharmacyPrescription[]>('/api/pharmacy/prescriptions/'),
  pharmacyPrescriptionReview: (id: number, payload: Record<string, unknown>) => request(`/api/pharmacy/prescriptions/${id}/review/`, { method: 'POST', body: JSON.stringify(payload) }),
  pharmacyPrescriptionFile: (id: number) => request<Blob>(`/api/pharmacy/prescriptions/${id}/file/`, {}, true, 'blob'),
  pharmacyOrders: () => request<PharmacyOrderRecord[]>('/api/pharmacy/orders/'),
  pharmacyOrderAction: (id: number, payload: Record<string, unknown>) => request<PharmacyOrderRecord>(`/api/pharmacy/orders/${id}/action/`, { method: 'POST', body: JSON.stringify(payload) }),
  pharmacyUndoOrder: (id: number, version: number, expected_status: string) => request<PharmacyOrderRecord>(`/api/pharmacy/orders/${id}/undo/`, { method: 'POST', body: JSON.stringify({ version, expected_status }) }),
  pharmacyRiders: () => request<{ id: number; name: string; vehicle: string }[]>('/api/pharmacy/riders/'),
  pharmacyHandoff: (id: number, version: number, rider_id: number) => request<PharmacyOrderRecord>(`/api/pharmacy/orders/${id}/handoff/`, { method: 'POST', body: JSON.stringify({ version, rider_id }) }),
  pharmacyTeam: () => request<{ id: number; name: string; email: string; role: string; verified_pharmacist: boolean; active: boolean }[]>('/api/pharmacy/team/'),
  pharmacyActivity: () => request<PharmacyActivity[]>('/api/pharmacy/activity/'),
  customerPrescriptionFile: (url: string) => { const path = new URL(url).pathname; if (!/^\/api\/customer\/prescriptions\/\d+\/file\/$/.test(path)) throw new ApiError('Invalid prescription file.'); return requestSupabase<Blob>(path, {}, true, 'blob'); },
  adminPharmacies: () => request<AdminPharmacy[]>('/api/administration/pharmacies/'),
  adminMedicines: () => request<AdminMedicine[]>('/api/administration/medicines/'),
  adminPharmacists: () => request<AdminPharmacist[]>('/api/administration/pharmacists/'),
  adminVerifyPharmacist: (id: number, payload: { verified: boolean; note: string }) => request<AdminPharmacist>(`/api/administration/pharmacists/${id}/verification/`, { method: 'POST', body: JSON.stringify(payload) }),
  adminReviewPharmacy: (id: string, payload: { status: AdminPharmacy['status']; notes: string; version: number }) => request<AdminPharmacy>(`/api/administration/pharmacies/${encodeURIComponent(id)}/review/`, { method: 'POST', body: JSON.stringify(payload) }),
  adminRemovePharmacy: (id: string, version: number) => request<void>(`/api/administration/pharmacies/${encodeURIComponent(id)}/remove/`, { method: 'DELETE', body: JSON.stringify({ version }) }),
  adminSetPharmacyLocation: (id: string, payload: { latitude: number; longitude: number }) => request<AdminPharmacy>(`/api/administration/pharmacies/${encodeURIComponent(id)}/location/`, { method: 'POST', body: JSON.stringify(payload) }),
  adminReviewMedicine: (id: string, payload: { status: AdminMedicine['status']; notes: string; version: number }) => request<AdminMedicine>(`/api/administration/medicines/${encodeURIComponent(id)}/review/`, { method: 'POST', body: JSON.stringify(payload) }),
  adminDocument: (id: number) => request<Blob>(`/api/administration/documents/${id}/`, {}, true, 'blob'),
  register: async (payload: { email: string; password: string; first_name: string; last_name: string; phone: string }) => {
    return await legacyAuth<ApiSession>({ ...payload, action: 'register' });
  },
  registerWithEmailVerification: async (payload: { email: string; password: string; first_name: string; last_name: string; phone: string }): Promise<
    { needsVerification: true; email: string } | { needsVerification: false; session: ApiSession }
  > => {
    if (!supabaseBase || !supabasePublishableKey) throw new ApiError('Supabase account service is not configured.');
    const email = payload.email.trim().toLowerCase();
    const full_name = `${payload.first_name.trim()} ${payload.last_name.trim()}`.trim();
    const redirectTarget = Platform.OS === 'web' && typeof window !== 'undefined'
      ? `${window.location.origin}/account/auth-callback`
      : 'medifind://account/auth-callback';
    let response: Response;
    try {
      response = await fetch(`${supabaseBase}/auth/v1/signup`, {
        method: 'POST',
        headers: { apikey: supabasePublishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password: payload.password,
          data: {
            first_name: payload.first_name.trim(),
            last_name: payload.last_name.trim(),
            full_name,
            phone: payload.phone.trim(),
          },
          gotrue_meta_security: {},
          code_challenge: undefined,
          redirect_to: redirectTarget,
        }),
      });
    } catch {
      throw new ApiError(`Can't reach the Supabase account service at ${supabaseBase}. Check your connection.`);
    }
    let body: Record<string, unknown> | null = null;
    try { body = await response.json() as Record<string, unknown>; } catch { /* no JSON */ }
    if (!response.ok) throw new ApiError(detailMessage(body), response.status);
    const access = typeof body?.access_token === 'string' ? body.access_token : '';
    const refresh = typeof body?.refresh_token === 'string' ? body.refresh_token : '';
    if (access && refresh) {
      await setSession({ access, refresh });
      const customer = await api.me();
      return { needsVerification: false, session: { customer, access, refresh } };
    }
    return { needsVerification: true, email };
  },
  verifySignupCode: async (email: string, code: string): Promise<ApiSession> => {
    if (!supabaseBase || !supabasePublishableKey) throw new ApiError('Supabase account service is not configured.');
    let response: Response;
    try {
      response = await fetch(`${supabaseBase}/auth/v1/verify`, {
        method: 'POST',
        headers: { apikey: supabasePublishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'signup', email: email.trim().toLowerCase(), token: code.trim() }),
      });
    } catch {
      throw new ApiError(`Can't reach the Supabase account service at ${supabaseBase}. Check your connection.`);
    }
    let body: Record<string, unknown> | null = null;
    try { body = await response.json() as Record<string, unknown>; } catch { /* no JSON */ }
    if (!response.ok) throw new ApiError(detailMessage(body) || 'Invalid or expired verification code.', response.status);
    const access = typeof body?.access_token === 'string' ? body.access_token : '';
    const refresh = typeof body?.refresh_token === 'string' ? body.refresh_token : '';
    if (!access || !refresh) throw new ApiError('Verification succeeded, but no session was returned. Try signing in.');
    await setSession({ access, refresh });
    const customer = await api.me();
    return { customer, access, refresh };
  },
  resendSignupCode: async (email: string) => {
    if (!supabaseBase || !supabasePublishableKey) throw new ApiError('Supabase account service is not configured.');
    const response = await fetch(`${supabaseBase}/auth/v1/resend`, {
      method: 'POST',
      headers: { apikey: supabasePublishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'signup', email: email.trim().toLowerCase() }),
    });
    if (!response.ok) {
      let body: unknown = null;
      try { body = await response.json(); } catch { /* no JSON */ }
      throw new ApiError(detailMessage(body), response.status);
    }
    return { detail: 'A new verification code has been sent to your email.' };
  },
  googleAuthUrl: () => {
    if (!supabaseBase) throw new ApiError('Supabase account service is not configured.');
    const redirectTarget = Platform.OS === 'web' && typeof window !== 'undefined'
      ? `${window.location.origin}/account/auth-callback`
      : 'medifind://account/auth-callback';
    return `${supabaseBase}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTarget)}`;
  },
  completeOAuthSession: async (access: string, refresh: string): Promise<ApiSession> => {
    await setSession({ access, refresh });
    const customer = await api.me();
    return { customer, access, refresh };
  },
  login: async (payload: { email: string; password: string }) => {
    return await legacyAuth<ApiSession>({ ...payload, action: 'login' });
  },
  riderMe: () => request<Rider>('/api/rider/me/'),
  riderApplication: () => request<RiderApplicationSession>('/api/rider/application/'),
  riderApply: (payload: RiderApplicationInput) => request<RiderApplication>('/api/rider/application/', { method: 'POST', body: JSON.stringify(payload) }),
  adminRiderApplications: () => request<RiderApplication[]>('/api/rider/applications/'),
  adminReviewRider: (id: number, payload: { status: 'Approved' | 'Rejected'; notes: string; version: number }) => request<RiderApplication>(`/api/rider/applications/${id}/review/`, { method: 'POST', body: JSON.stringify(payload) }),
  riderSetAvailability: (available: boolean) => request<Rider>('/api/rider/me/', { method: 'PATCH', body: JSON.stringify({ available }) }),
  riderDeliveries: (bucket = 'all') => request<RiderDelivery[]>(`/api/rider/deliveries/${bucket === 'all' ? '' : `?bucket=${bucket}`}`),
  riderAction: async (id: string, payload: Record<string, string | boolean>, proof?: { uri: string; name: string; mimeType: string }) => {
    if (!proof) return request<RiderDelivery>(`/api/rider/deliveries/${encodeURIComponent(id)}/action/`, { method: 'POST', body: JSON.stringify(payload) });
    const parameters = Object.fromEntries(Object.entries(payload).map(([key, value]) => [key, String(value)]));
    return uploadSupabaseFile<RiderDelivery>(`/api/rider/deliveries/${encodeURIComponent(id)}/action/`, proof, { fieldName: 'proof', parameters });
  },
  riderReportIssue: async (id: string, payload: { reason: string; details: string }, photo?: { uri: string; name: string; mimeType: string }) => {
    if (!photo) return request<{ issue: { id: number; reason: string; details: string }; delivery: RiderDelivery }>(`/api/rider/deliveries/${encodeURIComponent(id)}/issues/`, { method: 'POST', body: JSON.stringify(payload) });
    return uploadSupabaseFile<{ issue: { id: number; reason: string; details: string }; delivery: RiderDelivery }>(`/api/rider/deliveries/${encodeURIComponent(id)}/issues/`, photo, { fieldName: 'photo', parameters: { reason: payload.reason, details: payload.details } });
  },
  customerDeliveryCode: (orderRef: string) => requestSupabase<{ code: string; delivery_status: string }>(`/api/customer/orders/${encodeURIComponent(orderRef)}/delivery-code/`),
  me: () => requestSupabase<ApiCustomer>('/api/auth/me/'),
  updateMe: (payload: { first_name: string; last_name: string; phone: string }) => requestSupabase<ApiCustomer>('/api/auth/me/', { method: 'PATCH', body: JSON.stringify(payload) }),
  updateProfilePhoto: (file: UploadFile) => uploadSupabaseFile<ApiCustomer>('/api/auth/me/photo/', file),
  logout: async () => {
    const version = sessionVersion;
    if (supabaseAccessToken && supabaseBase) await fetch(`${supabaseBase}/auth/v1/logout`, {
      method: 'POST', headers: { apikey: supabasePublishableKey, Authorization: `Bearer ${supabaseAccessToken}` },
    }).catch(() => undefined);
    await clearSession(version);
  },
  restoreSession,
  requestPasswordReset: async (email: string) => {
    if (!supabaseBase || !supabasePublishableKey) throw new ApiError('Supabase account service is not configured.');
    const redirectTarget = Platform.OS === 'web' && typeof window !== 'undefined' ? `${window.location.origin}/account/reset-password` : 'medifind://account/reset-password';
    const redirect = encodeURIComponent(redirectTarget);
    const response = await fetch(`${supabaseBase}/auth/v1/recover?redirect_to=${redirect}`, { method: 'POST', headers: { apikey: supabasePublishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
    if (!response.ok) {
      let body: unknown = null;
      try { body = await response.json(); } catch { /* response has no JSON body */ }
      throw new ApiError(detailMessage(body), response.status);
    }
    return { detail: 'If an account uses this email, a password reset link has been sent.' };
  },
  confirmPasswordReset: async (accessToken: string, tokenHash: string, newPassword: string, emailCode?: { email: string; code: string }) => {
    if (!supabaseBase || !supabasePublishableKey) throw new ApiError('Supabase account service is not configured.');
    let verifiedAccess = accessToken;
    if (!verifiedAccess && emailCode?.email && emailCode?.code) {
      const verify = await fetch(`${supabaseBase}/auth/v1/verify`, {
        method: 'POST',
        headers: { apikey: supabasePublishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'recovery', email: emailCode.email.trim().toLowerCase(), token: emailCode.code.trim() }),
      });
      if (!verify.ok) throw new ApiError('This reset code is invalid or expired.', verify.status);
      const session = await verify.json() as { access_token?: string };
      verifiedAccess = session.access_token || '';
    }
    if (!verifiedAccess && tokenHash) {
      const verify = await fetch(`${supabaseBase}/auth/v1/verify`, { method: 'POST', headers: { apikey: supabasePublishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'recovery', token_hash: tokenHash }) });
      if (!verify.ok) throw new ApiError('This password reset link is invalid or expired.', verify.status);
      const session = await verify.json() as { access_token?: string };
      verifiedAccess = session.access_token || '';
    }
    if (!verifiedAccess) throw new ApiError('This password reset link or code is incomplete or expired.');
    const response = await fetch(`${supabaseBase}/auth/v1/user`, { method: 'PUT', headers: { apikey: supabasePublishableKey, Authorization: `Bearer ${verifiedAccess}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: newPassword }) });
    if (!response.ok) {
      let body: unknown = null;
      try { body = await response.json(); } catch { /* response has no JSON body */ }
      throw new ApiError(detailMessage(body), response.status);
    }
    return { detail: 'Your password has been updated. You can now sign in.' };
  },
  listOrders: <T>() => requestSupabase<{ results?: T[] } | T[]>('/api/customer/orders/'),
  saveOrder: <T>(external_id: string, data: T) => requestSupabase<{ external_id: string; data: T }>('/api/customer/orders/', { method: 'POST', body: JSON.stringify({ external_id, data }) }),
  listPrescriptions: <T>() => requestSupabase<{ results?: T[] } | T[]>('/api/customer/prescriptions/'),
  savePrescription: async <T,>(external_id: string, data: T, file?: { uri: string; name: string; mimeType: string }) => {
    if (file) {
      return uploadSupabaseFile('/api/customer/prescriptions/', file, {
        fieldName: 'file',
        parameters: { external_id, data: JSON.stringify(data) },
      });
    }
    const body = new FormData();
    body.append('external_id', external_id);
    body.append('data', JSON.stringify(data));
    return requestSupabase('/api/customer/prescriptions/', { method: 'POST', body });
  },
};
