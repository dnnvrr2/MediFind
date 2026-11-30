import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { decryptJson, decryptText, encryptJson, encryptText } from "./fernet.ts";

type Customer = { id: number; email: string; full_name: string; first_name: string; last_name: string; phone: string; is_staff: boolean; is_active: boolean };
type MemberContext = { member: Record<string, unknown>; pharmacy: Record<string, unknown> };

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, PATCH, POST, DELETE, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

function error(status: number, detail: string) { return json({ detail }, status); }

async function bodyAndFile(req: Request) {
  const type = req.headers.get("content-type") || "";
  if (type.includes("multipart/form-data")) {
    const form = await req.formData();
    const body: Record<string, unknown> = {};
    for (const [key, value] of form.entries()) if (!(value instanceof File)) body[key] = value;
    return { body, form };
  }
  try {
    const value = await req.json();
    return { body: value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}, form: null };
  } catch {
    return { body: {}, form: null };
  }
}

async function memberFor(db: SupabaseClient, customerId: number, approved = true): Promise<MemberContext | Response> {
  const { data: member, error: memberError } = await db.from("pharmacies_pharmacymember")
    .select("id,role,verified_pharmacist,active,pharmacy_id,user_id")
    .eq("user_id", customerId).eq("active", true).maybeSingle();
  if (memberError) return error(503, "The pharmacy account is temporarily unavailable.");
  if (!member) return error(403, "An approved pharmacy membership is required.");
  const { data: pharmacy, error: pharmacyError } = await db.from("administration_pharmacyapplication")
    .select("*").eq("id", member.pharmacy_id).maybeSingle();
  if (pharmacyError) return error(503, "The pharmacy account is temporarily unavailable.");
  if (!pharmacy || pharmacy.status === "Archived" || (approved && pharmacy.status !== "Approved")) {
    return error(403, "An approved pharmacy membership is required.");
  }
  return { member, pharmacy };
}

function isMemberContext(value: MemberContext | Response): value is MemberContext { return !(value instanceof Response); }

function point(row: Record<string, unknown>, verified: boolean) {
  if (row.latitude === null || row.latitude === undefined || row.longitude === null || row.longitude === undefined) return null;
  if (verified && row.location_verified !== true) return null;
  return { lat: Number(row.latitude), lon: Number(row.longitude) };
}

function kindLabel(kind: string) {
  return kind === "FDA" ? "FDA license" : kind === "Business" ? "Business permit" : "Pharmacist credentials";
}

function suffix(path: unknown) {
  const match = typeof path === "string" ? path.match(/\.[a-z0-9]{1,8}$/i) : null;
  return match ? match[0].toLowerCase() : "";
}

async function applicationData(db: SupabaseClient, pharmacy: Record<string, unknown>) {
  const id = String(pharmacy.id);
  const [docs, history] = await Promise.all([
    db.from("administration_pharmacydocument").select("id,kind,file,created_at").eq("application_id", id).order("id"),
    db.from("administration_reviewevent").select("id,actor_email,previous_status,status,notes,created_at").eq("pharmacy_id", id).order("created_at", { ascending: false }),
  ]);
  if (docs.error || history.error) throw docs.error || history.error;
  return {
    id,
    name: pharmacy.name,
    address: pharmacy.address,
    applicant: pharmacy.applicant,
    email: pharmacy.email,
    phone: pharmacy.phone,
    hours: pharmacy.hours,
    contact_numbers: pharmacy.contact_numbers || [],
    opening_schedule: pharmacy.opening_schedule || [],
    is_open: pharmacy.is_open,
    accepts_orders: pharmacy.accepts_orders,
    point: point(pharmacy, true),
    submitted_point: point(pharmacy, false),
    status: pharmacy.status,
    notes: pharmacy.notes,
    version: pharmacy.version,
    documents: (docs.data || []).map((doc: Record<string, unknown>) => ({
      id: doc.id, kind: doc.kind, name: kindLabel(String(doc.kind)), created_at: doc.created_at,
      file_name: kindLabel(String(doc.kind)) + suffix(doc.file),
    })),
    history: (history.data || []).map((event: Record<string, unknown>) => ({
      id: event.id, actor_email: event.actor_email, previous_status: event.previous_status,
      status: event.status, notes: event.notes, created_at: event.created_at,
    })),
  };
}

function normalizeContact(value: string) {
  const clean = value.replace(/[\s()-]/g, "");
  if (/^09\d{9}$/.test(clean) || /^\+639\d{9}$/.test(clean)) return value;
  throw new Error("Start the mobile number with 09 or +63 and enter a valid number.");
}

const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function timeLabel(value: string) {
  const [h, m] = value.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

function validateSchedule(value: unknown) {
  if (!Array.isArray(value) || value.length !== 7) throw new Error("Set each day of the week exactly once.");
  const rows = value.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Use a valid opening schedule.");
    const row = raw as Record<string, unknown>;
    if (!Number.isInteger(row.day) || Number(row.day) < 0 || Number(row.day) > 6 || typeof row.open !== "boolean"
      || typeof row.allDay !== "boolean" || typeof row.opens !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.opens)
      || typeof row.closes !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.closes)) throw new Error("Use a valid opening schedule.");
    if (row.open && !row.allDay && row.opens === row.closes) throw new Error("Opening and closing times must differ. Select 24 hours for all-day opening.");
    return { day: Number(row.day), open: row.open, allDay: row.allDay, opens: row.opens, closes: row.closes };
  }).sort((a, b) => a.day - b.day);
  if (new Set(rows.map((row) => row.day)).size !== 7) throw new Error("Set each day of the week exactly once.");
  if (!rows.some((row) => row.open)) throw new Error("Choose at least one opening day.");
  const groups: { key: string; days: number[]; label: string }[] = [];
  for (const row of rows) {
    const key = !row.open ? "closed" : row.allDay ? "24h" : `${row.opens}-${row.closes}`;
    const label = !row.open ? "Closed" : row.allDay ? "24 hours" : `${timeLabel(row.opens)} - ${timeLabel(row.closes)}${row.closes < row.opens ? " (+1 day)" : ""}`;
    const last = groups.at(-1);
    if (last?.key === key) last.days.push(row.day);
    else groups.push({ key, days: [row.day], label });
  }
  const hours = groups.map((group) => {
    const days = group.days;
    const range = days.length === 7 ? "Every day" : days.length > 2 ? `${dayNames[days[0]]}-${dayNames[days.at(-1)!]}` : days.map((day) => dayNames[day]).join(", ");
    return `${range}: ${group.label}`;
  }).join("; ");
  return { rows, hours };
}

function applicationInput(source: Record<string, unknown>, existing: Record<string, unknown> | null, partial: boolean) {
  const allowed = new Set(["name", "address", "applicant", "email", "phone", "hours", "contact_numbers", "opening_schedule", "latitude", "longitude"]);
  for (const key of Object.keys(source)) if (!allowed.has(key)) throw new Error(`Unknown field: ${key}.`);
  const result: Record<string, unknown> = {};
  for (const key of ["name", "address", "applicant", "email", "phone", "hours"] as const) {
    if (Object.hasOwn(source, key)) {
      const value = source[key];
      if (typeof value !== "string") throw new Error(`${key.replaceAll("_", " ")} must be text.`);
      const limit = key === "address" ? 500 : key === "hours" ? 500 : key === "email" ? 254 : key === "phone" ? 24 : 150;
      if (value.length > limit || (!partial && key !== "phone" && key !== "hours" && !value.trim())) throw new Error(`Enter a valid ${key.replaceAll("_", " ")}.`);
      result[key] = value.trim();
    }
  }
  if (Object.hasOwn(source, "email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(source.email))) throw new Error("Enter a valid email address.");
  if (Object.hasOwn(source, "contact_numbers")) {
    if (!Array.isArray(source.contact_numbers) || source.contact_numbers.length > 5 || source.contact_numbers.some((v) => typeof v !== "string")) throw new Error("Enter up to five contact numbers.");
    const numbers = (source.contact_numbers as string[]).map(normalizeContact);
    const canonical = numbers.map((v) => v.replace(/[\s()-]/g, "").replace(/^09/, "+639"));
    if (new Set(canonical).size !== canonical.length) throw new Error("Remove duplicate contact numbers.");
    result.contact_numbers = numbers;
    result.phone = numbers[0] || "";
  } else if (Object.hasOwn(source, "phone")) {
    const phone = String(source.phone).trim();
    result.phone = phone ? normalizeContact(phone) : "";
    result.contact_numbers = phone ? [result.phone] : [];
  }
  if (Object.hasOwn(source, "opening_schedule")) {
    const schedule = validateSchedule(source.opening_schedule);
    result.opening_schedule = schedule.rows;
    result.hours = schedule.hours;
  } else if (Object.hasOwn(source, "hours")) {
    result.opening_schedule = [];
  }
  const hasPin = Object.hasOwn(source, "latitude") || Object.hasOwn(source, "longitude");
  if (hasPin) {
    if (!(Object.hasOwn(source, "latitude") && Object.hasOwn(source, "longitude") && Object.hasOwn(source, "address"))) throw new Error("Confirm both the map pin and the branch address.");
    const latitude = Number(source.latitude);
    const longitude = Number(source.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) throw new Error("Enter valid map coordinates.");
    result.latitude = latitude.toFixed(6);
    result.longitude = longitude.toFixed(6);
  }
  if (existing && (Object.hasOwn(source, "address") || hasPin)) {
    const addressChanged = Object.hasOwn(source, "address") && source.address !== existing.address;
    const pinChanged = hasPin && (Number(source.latitude) !== Number(existing.latitude) || Number(source.longitude) !== Number(existing.longitude));
    if (addressChanged || pinChanged) result.location_verified = false;
    if (addressChanged && !hasPin) { result.latitude = null; result.longitude = null; }
  }
  return result;
}

async function saveAudit(db: SupabaseClient, pharmacyId: string, actorId: number, action: string, target = "", note = "", payload: unknown = {}) {
  const [encryptedNote, encryptedPayload] = await Promise.all([encryptText(note), encryptJson(payload)]);
  const { error: auditError } = await db.from("pharmacies_pharmacyaudit").insert({
    pharmacy_id: pharmacyId, actor_id: actorId, action, target: String(target), note: encryptedNote, payload: encryptedPayload,
    created_at: new Date().toISOString(),
  });
  if (auditError) throw auditError;
}

async function appendHistory(db: SupabaseClient, pharmacyId: string, actor: Customer, previous: string, status: string, notes: string) {
  const { error: historyError } = await db.from("administration_reviewevent").insert({
    pharmacy_id: pharmacyId, actor_id: actor.id, actor_email: actor.email, previous_status: previous, status, notes,
  });
  if (historyError) throw historyError;
}

async function pharmacyFile(db: SupabaseClient, filePath: string, filename: string) {
  if (filePath.includes("..")) return error(404, "Not found.");
  const { data, error: downloadError } = await db.storage.from("medifind-private").download(filePath);
  if (downloadError || !data) return error(404, "Not found.");
  return new Response(data, {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": data.type || "application/octet-stream", "Content-Disposition": `attachment; filename="${filename.replace(/[\r\n\"]+/g, "_")}"`, "Cache-Control": "private, no-store" },
  });
}

function bytesEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function sha256Hex(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function publicId(medicine: Record<string, unknown>) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(
    [medicine.name, medicine.generic, medicine.strength, medicine.form, medicine.unit].map((v) => String(v || "").trim().toLowerCase()).concat(medicine.prescription ? "True" : "False").join("|"),
  )).then((digest) => `catalog-${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32)}`);
}

function medicineData(row: Record<string, unknown>) {
  return { id: row.id, name: row.name, description: row.description, generic: row.generic, strength: row.strength, form: row.form, unit: row.unit, prescription: row.prescription, pharmacy_id: row.pharmacy_id, status: row.status, notes: row.notes, version: row.version, created_at: row.created_at };
}

async function pharmacyMedicineRows(db: SupabaseClient, pharmacyId: string) {
  const { data: rows, error: rowsError } = await db.from("administration_medicinerequest").select("*")
    .eq("pharmacy_id", pharmacyId).neq("status", "Archived").order("created_at", { ascending: false });
  if (rowsError) throw rowsError;
  const items = rows || [];
  if (!items.length) return [];
  const ids = items.map((row: Record<string, unknown>) => String(row.id));
  const [inventory, history] = await Promise.all([
    db.from("pharmacies_inventory").select("medicine_id,price,stock,reserved,available,low_stock,version").in("medicine_id", ids),
    db.from("administration_reviewevent").select("id,medicine_id,actor_email,previous_status,status,notes,created_at").in("medicine_id", ids).order("created_at", { ascending: false }),
  ]);
  if (inventory.error || history.error) throw inventory.error || history.error;
  const inventoryByMedicine = new Map((inventory.data || []).map((row: Record<string, unknown>) => [String(row.medicine_id), row]));
  const eventsByMedicine = new Map<string, Record<string, unknown>[]>();
  for (const row of history.data || []) {
    const id = String(row.medicine_id);
    const list = eventsByMedicine.get(id) || [];
    list.push({ id: row.id, actor_email: row.actor_email, previous_status: row.previous_status, status: row.status, notes: row.notes, created_at: row.created_at });
    eventsByMedicine.set(id, list);
  }
  const result = [];
  for (const row of items) {
    const medicine = { ...medicineData(row), catalog_id: await publicId(row), generic: row.generic, strength: row.strength, form: row.form, unit: row.unit, prescription: row.prescription } as Record<string, unknown>;
    const stock = inventoryByMedicine.get(String(row.id));
    medicine.inventory = stock ? { price: String(stock.price), stock: stock.stock, reserved: stock.reserved, available: stock.available, low_stock: stock.low_stock, version: stock.version } : null;
    medicine.history = eventsByMedicine.get(String(row.id)) || [];
    result.push(medicine);
  }
  return result;
}

async function uploadDocument(db: SupabaseClient, member: MemberContext, customer: Customer, form: FormData | null, kindValue: unknown) {
  if (member.member.role !== "owner" || !["Draft", "Needs Info", "Rejected"].includes(String(member.pharmacy.status))) {
    return error(403, "Documents can only be updated by the owner before resubmission.");
  }
  const kind = String(kindValue || "");
  const file = form?.get("file");
  if (!["FDA", "Business", "Pharmacist"].includes(kind) || !(file instanceof File)) return error(400, "Choose a document type and file.");
  if (file.size > 10 * 1024 * 1024) return error(400, "Documents must be at most 10 MB.");
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || "";
  const allowed: Record<string, { mime: string; signature: number[] }> = {
    pdf: { mime: "application/pdf", signature: [0x25, 0x50, 0x44, 0x46, 0x2d] },
    png: { mime: "image/png", signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
    jpg: { mime: "image/jpeg", signature: [0xff, 0xd8, 0xff] },
    jpeg: { mime: "image/jpeg", signature: [0xff, 0xd8, 0xff] },
  };
  const rule = allowed[extension];
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!rule || !rule.signature.every((value, index) => bytes[index] === value)) return error(400, "Upload a valid PDF, PNG, or JPEG document.");
  const path = `pharmacy-applications/${member.pharmacy.id}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await db.storage.from("medifind-private").upload(path, bytes, { contentType: rule.mime, upsert: false });
  if (uploadError) return error(503, "The document could not be uploaded. Try again.");
  const { data: previous } = await db.from("administration_pharmacydocument").select("file")
    .eq("application_id", member.pharmacy.id).eq("kind", kind).maybeSingle();
  const { error: saveError } = await db.from("administration_pharmacydocument").upsert({
    application_id: member.pharmacy.id, kind, file: path,
  }, { onConflict: "application_id,kind" });
  if (saveError) {
    await db.storage.from("medifind-private").remove([path]);
    return error(503, "The document could not be saved. Try again.");
  }
  const { data: updated, error: updateError } = await db.from("administration_pharmacyapplication")
    .update({ version: Number(member.pharmacy.version) + 1, updated_at: new Date().toISOString() })
    .eq("id", member.pharmacy.id).eq("version", member.pharmacy.version).select("*").maybeSingle();
  if (updateError || !updated) {
    if (previous?.file) {
      await db.from("administration_pharmacydocument").update({ file: previous.file })
        .eq("application_id", member.pharmacy.id).eq("kind", kind);
    } else {
      await db.from("administration_pharmacydocument").delete()
        .eq("application_id", member.pharmacy.id).eq("kind", kind);
    }
    await db.storage.from("medifind-private").remove([path]);
    return error(409, "This application changed. Refresh before replacing documents.");
  }
  if (previous?.file && previous.file !== path) await db.storage.from("medifind-private").remove([String(previous.file)]);
  await saveAudit(db, String(member.pharmacy.id), customer.id, "Document uploaded", kind);
  return json(await applicationData(db, updated));
}

async function pharmacyDocument(db: SupabaseClient, member: MemberContext, id: number) {
  const { data, error: docError } = await db.from("administration_pharmacydocument").select("id,kind,file,application_id")
    .eq("id", id).eq("application_id", member.pharmacy.id).maybeSingle();
  if (docError) return error(503, "The document service is temporarily unavailable.");
  if (!data?.file || typeof data.file !== "string") return error(404, "Not found.");
  return await pharmacyFile(db, data.file, kindLabel(String(data.kind)) + suffix(data.file));
}

async function listTeam(db: SupabaseClient, member: MemberContext) {
  let query = db.from("pharmacies_pharmacymember").select("id,role,verified_pharmacist,active,user_id")
    .eq("pharmacy_id", member.pharmacy.id);
  if (member.member.role !== "owner") query = query.eq("id", member.member.id);
  const { data: rows, error: memberError } = await query.order("id");
  if (memberError) throw memberError;
  const userIds = [...new Set((rows || []).map((row: Record<string, unknown>) => Number(row.user_id)))];
  const { data: users, error: userError } = await db.from("accounts_customer").select("id,full_name,email").in("id", userIds);
  if (userError) throw userError;
  const usersById = new Map((users || []).map((row: Record<string, unknown>) => [Number(row.id), row]));
  return (rows || []).map((row: Record<string, unknown>) => ({
    id: row.id, name: usersById.get(Number(row.user_id))?.full_name || "", email: usersById.get(Number(row.user_id))?.email || "",
    role: row.role, verified_pharmacist: row.verified_pharmacist, active: row.active,
  }));
}

async function invitationData(row: Record<string, unknown>, pharmacyName: string) {
  return { id: String(row.id), pharmacy: pharmacyName, email: row.email, role: row.role, status: row.status, expires_at: row.expires_at, requires_renewal: !Boolean(row.code_digest) };
}

async function listInvitations(db: SupabaseClient, customer: Customer, url: URL) {
  if (url.searchParams.get("scope") === "sent") {
    const member = await memberFor(db, customer.id);
    if (!isMemberContext(member)) return member;
    if (member.member.role !== "owner") return error(403, "Only the owner can manage invitations.");
    const { data, error: inviteError } = await db.from("pharmacies_pharmacyinvitation")
      .select("id,email,role,status,expires_at,code_digest,pharmacy_id,administration_pharmacyapplication(name)")
      .eq("pharmacy_id", member.pharmacy.id).eq("status", "pending").gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false });
    if (inviteError) throw inviteError;
    return json(await Promise.all((data || []).map((row: Record<string, unknown>) => invitationData(row, member.pharmacy.name as string))));
  }
  const { data, error: inviteError } = await db.from("pharmacies_pharmacyinvitation")
    .select("id,email,role,status,expires_at,code_digest,pharmacy_id,pharmacy:administration_pharmacyapplication!inner(name,status)")
    .ilike("email", customer.email).eq("status", "pending").gt("expires_at", new Date().toISOString());
  if (inviteError) throw inviteError;
  return json((data || []).filter((row: Record<string, unknown>) => (row.pharmacy as Record<string, unknown>)?.status === "Approved")
    .map((row: Record<string, unknown>) => invitationData(row, String((row.pharmacy as Record<string, unknown>)?.name || ""))));
}

async function createInvitation(db: SupabaseClient, customer: Customer, req: Request) {
  const member = await memberFor(db, customer.id);
  if (!isMemberContext(member)) return member;
  if (member.member.role !== "owner") return error(403, "Only the owner can invite pharmacy staff.");
  const { body } = await bodyAndFile(req);
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const role = body.role;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !["staff", "pharmacist"].includes(String(role))) return error(400, "Enter a valid email and staff role.");
  const { data: linked, error: linkedError } = await db.from("pharmacies_pharmacymember")
    .select("id,accounts_customer!inner(email)").ilike("accounts_customer.email", email).maybeSingle();
  if (linkedError) throw linkedError;
  if (linked) return error(400, "This account is already linked to a pharmacy.");
  const { data: accounts, error: accountError } = await db.from("accounts_customer").select("id").ilike("email", email).limit(1);
  if (accountError) throw accountError;
  const rawCode = [...crypto.getRandomValues(new Uint8Array(24))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const codeDigest = await sha256Hex(rawCode);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: pending, error: pendingError } = await db.from("pharmacies_pharmacyinvitation").select("id")
    .eq("pharmacy_id", member.pharmacy.id).eq("email", email).eq("status", "pending").maybeSingle();
  if (pendingError) throw pendingError;
  const values = {
    pharmacy_id: member.pharmacy.id, email, role, invited_by_id: customer.id,
    expires_at: expiresAt, code_digest: codeDigest, status: "pending",
  };
  const saved = pending
    ? await db.from("pharmacies_pharmacyinvitation").update(values).eq("id", pending.id).select("*").single()
    : await db.from("pharmacies_pharmacyinvitation").insert({
      ...values,
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
    }).select("*").single();
  const row = saved.data;
  const insertError = saved.error;
  if (insertError) {
    if (insertError.code === "23505") return error(409, "A pending invitation already exists for this email.");
    throw insertError;
  }
  await saveAudit(db, String(member.pharmacy.id), customer.id, "Staff invited", email, String(role));
  const data = await invitationData(row, String(member.pharmacy.name));
  return json({ ...data, acceptance_code: rawCode, existing_account: (accounts || []).length > 0 }, 201);
}

async function acceptInvitation(db: SupabaseClient, customer: Customer, req: Request, id: string) {
  const { body } = await bodyAndFile(req);
  const code = typeof body.acceptance_code === "string" ? body.acceptance_code.trim() : "";
  if (!code || code.length > 200) return error(400, "Enter the invitation acceptance code.");
  const supplied = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)));
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  let invite: Record<string, unknown> | null = null;
  if (isUuid) {
    const { data, error: inviteError } = await db.from("pharmacies_pharmacyinvitation")
      .select("*").eq("id", id).maybeSingle();
    if (inviteError) throw inviteError;
    invite = data;
  } else {
    const { data, error: inviteError } = await db.from("pharmacies_pharmacyinvitation")
      .select("*").ilike("email", customer.email).eq("status", "pending").gt("expires_at", new Date().toISOString());
    if (inviteError) throw inviteError;
    invite = (data || []).find((row: Record<string, unknown>) => {
      const stored = new Uint8Array((String(row.code_digest || "").match(/.{2}/g) || []).map((pair) => Number.parseInt(pair, 16)));
      return bytesEqual(supplied, stored);
    }) || null;
  }
  if (!invite || String(invite.email).toLowerCase() !== customer.email.toLowerCase() || invite.status !== "pending"
    || new Date(String(invite.expires_at)).getTime() <= Date.now()) return error(404, "This invitation is unavailable or expired.");
  const stored = new Uint8Array((String(invite.code_digest).match(/.{2}/g) || []).map((pair) => Number.parseInt(pair, 16)));
  if (!bytesEqual(supplied, stored)) return error(400, "The invitation acceptance code is incorrect.");
  const { data: pharmacy, error: pharmacyError } = await db.from("administration_pharmacyapplication").select("id,name,status")
    .eq("id", invite.pharmacy_id).maybeSingle();
  if (pharmacyError) throw pharmacyError;
  if (!pharmacy || pharmacy.status !== "Approved") return error(400, "This pharmacy is not approved.");
  const { data: existing, error: existingError } = await db.from("pharmacies_pharmacymember").select("id").eq("user_id", customer.id).maybeSingle();
  if (existingError) throw existingError;
  if (existing) return error(409, "This account is already linked to a pharmacy.");
  const { error: memberError } = await db.from("pharmacies_pharmacymember").insert({
    user_id: customer.id, pharmacy_id: invite.pharmacy_id, role: invite.role, verified_pharmacist: false, active: true,
  });
  if (memberError) return error(memberError.code === "23505" ? 409 : 503, "The invitation could not be accepted. Refresh and try again.");
  const { error: updateError } = await db.from("pharmacies_pharmacyinvitation").update({ status: "accepted", code_digest: "" })
    .eq("id", invite.id).eq("status", "pending");
  if (updateError) throw updateError;
  await saveAudit(db, String(invite.pharmacy_id), customer.id, "Staff invitation accepted", String(invite.id));
  return new Response(null, { status: 204, headers: corsHeaders });
}

async function cancelInvitation(db: SupabaseClient, customer: Customer, id: string) {
  const member = await memberFor(db, customer.id);
  if (!isMemberContext(member)) return member;
  if (member.member.role !== "owner") return error(403, "Only the owner can manage invitations.");
  const { data: invite, error: inviteError } = await db.from("pharmacies_pharmacyinvitation").select("id,email,role")
    .eq("id", id).eq("pharmacy_id", member.pharmacy.id).eq("status", "pending").maybeSingle();
  if (inviteError) throw inviteError;
  if (!invite) return error(404, "Invitation not found.");
  const { error: updateError } = await db.from("pharmacies_pharmacyinvitation").update({ status: "cancelled", code_digest: "" })
    .eq("id", id).eq("status", "pending");
  if (updateError) throw updateError;
  await saveAudit(db, String(member.pharmacy.id), customer.id, "Staff invitation cancelled", invite.email, String(invite.role));
  return new Response(null, { status: 204, headers: corsHeaders });
}

async function pharmacyActivity(db: SupabaseClient, customer: Customer, member: MemberContext) {
  const { data: rows, error: activityError } = await db.from("pharmacies_pharmacyaudit").select("id,action,target,note,payload,created_at,actor_id")
    .eq("pharmacy_id", member.pharmacy.id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50);
  if (activityError) throw activityError;
  const actors = [...new Set((rows || []).map((row: Record<string, unknown>) => Number(row.actor_id)))];
  const { data: users, error: usersError } = await db.from("accounts_customer").select("id,full_name,email").in("id", actors);
  if (usersError) throw usersError;
  const byId = new Map((users || []).map((row: Record<string, unknown>) => [Number(row.id), row]));
  const result = [];
  for (const row of rows || []) {
    const action = String(row.action);
    result.push({
      id: row.id, action, target: row.target, note: !member.member.verified_pharmacist && action.startsWith("Prescription") ? "" : await decryptText(row.note),
      actor: byId.get(Number(row.actor_id))?.full_name || byId.get(Number(row.actor_id))?.email || "",
      payload: await decryptJson(row.payload), created_at: row.created_at,
    });
  }
  return json(result, 200, { "Cache-Control": "private, no-store" });
}

async function saveApplication(db: SupabaseClient, customer: Customer, req: Request) {
  const { body } = await bodyAndFile(req);
  const membership = await db.from("pharmacies_pharmacymember").select("id").eq("user_id", customer.id).maybeSingle();
  if (membership.error) throw membership.error;
  if (membership.data) return error(409, "This account is already linked to a pharmacy.");
  let values: Record<string, unknown>;
  try { values = applicationInput(body, null, false); }
  catch (e) { return error(400, e instanceof Error ? e.message : "Enter valid branch details."); }
  const { data: app, error: createError } = await db.from("administration_pharmacyapplication").insert({
    ...values, status: "Draft", is_open: false, accepts_orders: false,
  }).select("*").single();
  if (createError) throw createError;
  const { error: memberError } = await db.from("pharmacies_pharmacymember").insert({ user_id: customer.id, pharmacy_id: app.id, role: "owner", active: true, verified_pharmacist: false });
  if (memberError) {
    await db.from("administration_pharmacyapplication").delete().eq("id", app.id);
    return error(409, "This account is already linked to a pharmacy.");
  }
  const { error: historyError } = await db.from("administration_reviewevent").insert({ pharmacy_id: app.id, actor_id: customer.id, actor_email: customer.email, previous_status: "", status: "Draft", notes: "Application draft created." });
  if (historyError) throw historyError;
  return json(await applicationData(db, app), 201);
}

async function updateApplication(db: SupabaseClient, customer: Customer, req: Request) {
  const member = await memberFor(db, customer.id, false);
  if (!isMemberContext(member)) return member;
  if (member.member.role !== "owner") return error(403, "Only the pharmacy owner may edit branch details.");
  if (member.pharmacy.status === "Pending") return error(409, "Wait for the application review before editing.");
  const { body } = await bodyAndFile(req);
  let values: Record<string, unknown>;
  try { values = applicationInput(body, member.pharmacy, true); }
  catch (e) { return error(400, e instanceof Error ? e.message : "Enter valid branch details."); }
  if (member.pharmacy.status === "Approved" && Object.keys(values).some((key) => !["phone", "hours", "contact_numbers", "opening_schedule"].includes(key))) {
    return error(400, "Approved registration details require staff review. You can update phone and opening hours.");
  }
  if (!Object.keys(values).length) return json(await applicationData(db, member.pharmacy));
  const { data: updated, error: updateError } = await db.from("administration_pharmacyapplication")
    .update({ ...values, version: Number(member.pharmacy.version) + 1, updated_at: new Date().toISOString() })
    .eq("id", member.pharmacy.id).eq("version", member.pharmacy.version).select("*").maybeSingle();
  if (updateError) throw updateError;
  if (!updated) return error(409, "This application changed. Refresh before editing it again.");
  await saveAudit(db, String(member.pharmacy.id), customer.id, "Branch details updated");
  return json(await applicationData(db, updated));
}

async function submitApplication(db: SupabaseClient, customer: Customer) {
  const member = await memberFor(db, customer.id, false);
  if (!isMemberContext(member)) return member;
  if (member.member.role !== "owner") return error(403, "Only the owner may submit this application.");
  if (!["Draft", "Needs Info", "Rejected"].includes(String(member.pharmacy.status))) return error(409, "This application is already submitted or approved.");
  if (!String(member.pharmacy.phone || "").trim() || !String(member.pharmacy.hours || "").trim()) return error(400, "Complete the branch phone and opening hours before submission.");
  if (member.pharmacy.latitude === null || member.pharmacy.latitude === undefined
    || member.pharmacy.longitude === null || member.pharmacy.longitude === undefined) return error(400, "Place a map pin and confirm your branch address before submitting.");
  const { data: docs, error: docError } = await db.from("administration_pharmacydocument").select("kind,file")
    .eq("application_id", member.pharmacy.id);
  if (docError) throw docError;
  const required = ["FDA", "Business", "Pharmacist"];
  const byKind = new Map((docs || []).map((row: Record<string, unknown>) => [String(row.kind), String(row.file || "")]));
  if (required.some((kind) => !byKind.has(kind))) return error(400, "Attach all three required documents before submission.");
  for (const kind of required) {
    const path = byKind.get(kind)!;
    if (!path) return error(400, "A document is missing. Replace it before submission.");
    const { data, error: fileError } = await db.storage.from("medifind-private").download(path);
    if (fileError || !data) return error(400, "A document is missing. Replace it before submission.");
  }
  const { data: updated, error: updateError } = await db.from("administration_pharmacyapplication").update({
    status: "Pending", version: Number(member.pharmacy.version) + 1, updated_at: new Date().toISOString(),
  }).eq("id", member.pharmacy.id).eq("version", member.pharmacy.version).in("status", ["Draft", "Needs Info", "Rejected"]).select("*").maybeSingle();
  if (updateError) throw updateError;
  if (!updated) return error(409, "This application changed. Refresh before submitting it again.");
  await appendHistory(db, String(member.pharmacy.id), customer, String(member.pharmacy.status), "Pending", "Application submitted for review.");
  return json(await applicationData(db, updated));
}

async function setPharmacyFlag(db: SupabaseClient, customer: Customer, req: Request, field: "is_open" | "accepts_orders") {
  const member = await memberFor(db, customer.id);
  if (!isMemberContext(member)) return member;
  if (!["owner", "pharmacist"].includes(String(member.member.role))) return error(403, field === "is_open" ? "Only an owner or pharmacist can change opening status." : "Only an owner or pharmacist can change order acceptance.");
  const { body } = await bodyAndFile(req);
  const key = field;
  if (typeof body[key] !== "boolean") return error(400, field === "is_open" ? "Opening status must be true or false." : "Order acceptance must be true or false.");
  const { data: updated, error: updateError } = await db.from("administration_pharmacyapplication")
    .update({ [field]: body[key], updated_at: new Date().toISOString() }).eq("id", member.pharmacy.id).select("*").single();
  if (updateError) throw updateError;
  await saveAudit(db, String(member.pharmacy.id), customer.id, field === "is_open" ? (body[key] ? "Opened" : "Closed") : (body[key] ? "Orders enabled" : "Orders paused"));
  return json(await applicationData(db, updated));
}

async function pharmacyMedicines(db: SupabaseClient, customer: Customer, req: Request) {
  const member = await memberFor(db, customer.id);
  if (!isMemberContext(member)) return member;
  if (req.method === "GET") return json(await pharmacyMedicineRows(db, String(member.pharmacy.id)), 200, { "Cache-Control": "private, no-store" });
  if (req.method !== "POST") return error(405, "Method not allowed.");
  const { body } = await bodyAndFile(req);
  const fields = ["name", "generic", "strength", "form", "unit"] as const;
  const values: Record<string, unknown> = {};
  for (const key of fields) {
    const value = body[key];
    const limit = key === "name" || key === "generic" ? 150 : key === "strength" ? 100 : key === "form" ? 80 : 40;
    if (typeof value !== "string" || !value.trim() || value.length > limit) return error(400, `Enter a valid ${key}.`);
    values[key] = value.trim();
  }
  if (typeof body.prescription !== "boolean") return error(400, "Choose whether the medicine requires a prescription.");
  values.prescription = body.prescription;
  values.description = `${values.strength} - ${values.form}`.slice(0, 150);
  const medicineId = typeof body.id === "string" ? body.id : "";
  let row: Record<string, unknown> | null = null;
  let previous = "";
  if (medicineId) {
    const { data: current, error: findError } = await db.from("administration_medicinerequest").select("*")
      .eq("id", medicineId).eq("pharmacy_id", member.pharmacy.id).neq("status", "Archived").maybeSingle();
    if (findError) throw findError;
    if (!current) return error(404, "Medicine request not found.");
    if (current.status === "Approved") return error(409, "Approved product details cannot be changed. Request another formulation instead.");
    previous = String(current.status);
    const result = await db.from("administration_medicinerequest").update({
      ...values, status: "Pending", notes: "", version: Number(current.version) + 1, updated_at: new Date().toISOString(),
    }).eq("id", medicineId).eq("version", current.version).select("*").maybeSingle();
    if (result.error) {
      if (result.error.code === "23505") return error(409, "This medicine request already exists.");
      throw result.error;
    }
    row = result.data;
    if (!row) return error(409, "This medicine request changed. Refresh before editing it again.");
  } else {
    const result = await db.from("administration_medicinerequest").insert({
      ...values, pharmacy_id: member.pharmacy.id, status: "Pending", version: 1, notes: "",
    }).select("*").single();
    if (result.error) {
      if (result.error.code === "23505") return error(409, "This medicine request already exists.");
      throw result.error;
    }
    row = result.data;
  }
  const { error: historyError } = await db.from("administration_reviewevent").insert({
    medicine_id: row.id, actor_id: customer.id, actor_email: customer.email, previous_status: previous, status: "Pending", notes: "Submitted by pharmacy.",
  });
  if (historyError) throw historyError;
  await saveAudit(db, String(member.pharmacy.id), customer.id, "Medicine requested", String(row.id));
  const data = await pharmacyMedicineRows(db, String(member.pharmacy.id));
  const serialized = data.find((item: Record<string, unknown>) => String(item.id) === String(row!.id));
  return json(serialized || medicineData(row), medicineId ? 200 : 201);
}

async function updateInventory(db: SupabaseClient, customer: Customer, medicineId: string, req: Request) {
  const member = await memberFor(db, customer.id);
  if (!isMemberContext(member)) return member;
  const { body } = await bodyAndFile(req);
  const version = Number(body.version);
  const price = Number(body.price);
  const stock = Number(body.stock);
  const lowStock = Number(body.low_stock);
  if (!Number.isInteger(version) || version < 0 || !Number.isFinite(price) || price < 0 || Math.round(price * 100) !== price * 100
    || !Number.isInteger(stock) || stock < 0 || stock > 1_000_000 || !Number.isInteger(lowStock) || lowStock < 0 || lowStock > 1_000_000
    || typeof body.available !== "boolean") return error(400, "Enter valid price, stock, low-stock, availability, and version values.");
  const { data: medicine, error: medicineError } = await db.from("administration_medicinerequest").select("id,status")
    .eq("id", medicineId).eq("pharmacy_id", member.pharmacy.id).maybeSingle();
  if (medicineError) throw medicineError;
  if (!medicine || medicine.status !== "Approved") return error(404, "Approved medicine not found.");
  const { data: current, error: inventoryError } = await db.from("pharmacies_inventory").select("*").eq("medicine_id", medicineId).maybeSingle();
  if (inventoryError) throw inventoryError;
  if ((current ? Number(current.version) : 0) !== version) return error(409, "Inventory changed. Refresh before saving again.");
  if (current && stock < Number(current.reserved)) return error(400, "Stock cannot be lower than the reserved quantity.");
  let nextVersion = 1;
  if (current) {
    const { data: updated, error: updateError } = await db.from("pharmacies_inventory").update({
      price: price.toFixed(2), stock, low_stock: lowStock, available: body.available, version: version + 1, updated_at: new Date().toISOString(),
    }).eq("id", current.id).eq("version", version).select("version").maybeSingle();
    if (updateError) throw updateError;
    if (!updated) return error(409, "Inventory changed. Refresh before saving again.");
    nextVersion = Number(updated.version);
  } else {
    const { data: inserted, error: insertError } = await db.from("pharmacies_inventory").insert({
      medicine_id: medicineId, price: price.toFixed(2), stock, reserved: 0, low_stock: lowStock, available: body.available, version: 1,
      updated_at: new Date().toISOString(),
    }).select("version").single();
    if (insertError) {
      if (insertError.code === "23505") return error(409, "Inventory changed. Refresh before saving again.");
      throw insertError;
    }
    nextVersion = Number(inserted.version);
  }
  await saveAudit(db, String(member.pharmacy.id), customer.id, "Inventory updated", medicineId);
  return json({ version: nextVersion });
}

const stockFields = ["medicine_id", "name", "strength", "form", "unit", "stock", "price", "low_stock", "available"];
const maxCsvBytes = 2 * 1024 * 1024;
const maxCsvRows = 1000;

function csvRows(text: string, delimiter: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === delimiter) { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += char;
  }
  if (quoted) throw new Error("Could not read this CSV. Export it as UTF-8 with a header row.");
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function sniffDelimiter(text: string) {
  let line = ""; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { i++; continue; }
    if (char === '"') quoted = !quoted;
    if (!quoted && (char === "\n" || char === "\r")) break;
    line += char;
  }
  const counts = [",", ";", "\t"].map((delimiter) => {
    let count = 0; let inQuotes = false;
    for (const char of line) {
      if (char === '"') inQuotes = !inQuotes;
      else if (!inQuotes && char === delimiter) count++;
    }
    return { delimiter, count };
  }).sort((a, b) => b.count - a.count);
  return counts[0].count ? counts[0].delimiter : ",";
}

function cleanMapping(value: unknown, headers?: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid column mapping.");
  const input = value as Record<string, unknown>;
  if (Object.entries(input).some(([key, column]) => !stockFields.includes(key) || typeof column !== "string")) throw new Error("Invalid column mapping.");
  const result = Object.fromEntries(Object.entries(input).filter(([, column]) => Boolean(column))) as Record<string, string>;
  if (!result.stock || !(result.medicine_id || result.name)) throw new Error("Match the stock column and either medicine ID or medicine name.");
  if (new Set(Object.values(result)).size !== Object.values(result).length) throw new Error("Each CSV column can be matched to one field only.");
  if (headers && Object.values(result).some((column) => !headers.includes(column))) throw new Error("A matched column is missing from this file. Match the columns again.");
  if (Object.values(result).some((column) => column.length > 150)) throw new Error("Column names are too long.");
  return result;
}

async function ensureStockSettings(db: SupabaseClient, pharmacyId: string) {
  const { data, error: readError } = await db.from("pharmacies_stocksettings").select("*").eq("pharmacy_id", pharmacyId).maybeSingle();
  if (readError) throw readError;
  if (data) return data;
  const { data: inserted, error: insertError } = await db.from("pharmacies_stocksettings").insert({ pharmacy_id: pharmacyId, method: "manual", column_mapping: {}, version: 1 }).select("*").single();
  if (!insertError) return inserted;
  if (insertError.code !== "23505") throw insertError;
  const raced = await db.from("pharmacies_stocksettings").select("*").eq("pharmacy_id", pharmacyId).single();
  if (raced.error) throw raced.error;
  return raced.data;
}

async function stockSettingsData(db: SupabaseClient, member: MemberContext) {
  const config = await ensureStockSettings(db, String(member.pharmacy.id));
  const { data: history, error: historyError } = await db.from("pharmacies_stockimport")
    .select("id,filename,row_count,applied_at,actor_id").eq("pharmacy_id", member.pharmacy.id).eq("state", "applied")
    .order("applied_at", { ascending: false }).limit(5);
  if (historyError) throw historyError;
  const actors = [...new Set((history || []).map((row: Record<string, unknown>) => Number(row.actor_id)))];
  const { data: users, error: usersError } = actors.length
    ? await db.from("accounts_customer").select("id,full_name").in("id", actors)
    : { data: [], error: null };
  if (usersError) throw usersError;
  const usersById = new Map((users || []).map((row: Record<string, unknown>) => [Number(row.id), row.full_name]));
  const imports = (history || []).map((row: Record<string, unknown>) => ({
    id: String(row.id), filename: row.filename, rows: row.row_count, at: row.applied_at, actor: usersById.get(Number(row.actor_id)) || "",
  }));
  return { method: config.method, column_mapping: config.column_mapping || {}, version: config.version, can_configure: member.member.role === "owner", last_import: imports[0] || null, history: imports };
}

async function stockSettings(db: SupabaseClient, customer: Customer, req: Request) {
  const member = await memberFor(db, customer.id);
  if (!isMemberContext(member)) return member;
  if (req.method === "GET") return json(await stockSettingsData(db, member));
  if (req.method !== "PATCH") return error(405, "Method not allowed.");
  if (member.member.role !== "owner") return error(403, "Only the branch owner can change stock settings.");
  const { body } = await bodyAndFile(req);
  const version = Number(body.version);
  if (!Number.isInteger(version) || version < 1 || !["manual", "csv"].includes(String(body.method))) return error(400, "Enter valid stock settings.");
  let mapping: Record<string, string> | undefined;
  try { if (Object.hasOwn(body, "column_mapping")) mapping = cleanMapping(body.column_mapping); }
  catch (e) { return error(400, e instanceof Error ? e.message : "Invalid column mapping."); }
  const config = await ensureStockSettings(db, String(member.pharmacy.id));
  if (Number(config.version) !== version) return error(409, "Stock settings changed. Refresh before saving again.");
  const patch: Record<string, unknown> = { method: body.method, version: version + 1, updated_at: new Date().toISOString() };
  if (mapping) patch.column_mapping = mapping;
  const { data: updated, error: updateError } = await db.from("pharmacies_stocksettings").update(patch)
    .eq("id", config.id).eq("version", version).select("id").maybeSingle();
  if (updateError) throw updateError;
  if (!updated) return error(409, "Stock settings changed. Refresh before saving again.");
  await saveAudit(db, String(member.pharmacy.id), customer.id, "Stock settings updated", "", String(body.method));
  return json(await stockSettingsData(db, member));
}

async function stockTemplate(db: SupabaseClient, customer: Customer) {
  const member = await memberFor(db, customer.id);
  if (!isMemberContext(member)) return member;
  const { data: medicines, error: medicineError } = await db.from("administration_medicinerequest").select("id,name,strength,form,unit")
    .eq("pharmacy_id", member.pharmacy.id).eq("status", "Approved").order("name").order("strength").order("id");
  if (medicineError) throw medicineError;
  const ids = (medicines || []).map((row: Record<string, unknown>) => String(row.id));
  const { data: stock, error: stockError } = ids.length
    ? await db.from("pharmacies_inventory").select("medicine_id,stock,price,low_stock,available,reserved").in("medicine_id", ids)
    : { data: [], error: null };
  if (stockError) throw stockError;
  const stockByMedicine = new Map((stock || []).map((row: Record<string, unknown>) => [String(row.medicine_id), row]));
  const safe = (value: unknown) => {
    const text = String(value ?? "");
    return /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
  };
  const csvEscape = (value: unknown) => {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const rows = [[...stockFields, "reserved"].join(",")];
  for (const medicine of medicines || []) {
    const current = stockByMedicine.get(String(medicine.id));
    rows.push([
      String(medicine.id), safe(medicine.name), safe(medicine.strength), safe(medicine.form), safe(medicine.unit),
      current?.stock ?? "", current?.price ?? "", current?.low_stock ?? 10, current ? String(current.available).toLowerCase() : "true", current?.reserved ?? 0,
    ].map(csvEscape).join(","));
  }
  return json({ filename: "medifind-stock.csv", content: "\ufeff" + rows.join("\r\n") + "\r\n", count: (medicines || []).length });
}

async function uploadStockCsv(db: SupabaseClient, customer: Customer, req: Request) {
  const member = await memberFor(db, customer.id);
  if (!isMemberContext(member)) return member;
  const config = await ensureStockSettings(db, String(member.pharmacy.id));
  if (config.method !== "csv") return error(400, "The branch owner must enable CSV imports in Stock settings first.");
  const { form } = await bodyAndFile(req);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".csv")) return error(400, "Choose a .csv file exported as UTF-8.");
  if (file.size > maxCsvBytes) return error(400, "CSV files must be 2 MB or smaller.");
  let text: string;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\ufeff/, "");
    if (bytes.length > maxCsvBytes || text.includes("\0")) throw new Error();
  } catch {
    return error(400, "Could not read this CSV. Export it as UTF-8 with a header row.");
  }
  let parsed: string[][];
  try { parsed = csvRows(text, sniffDelimiter(text)); }
  catch (e) { return error(400, e instanceof Error ? e.message : "Could not read this CSV. Export it as UTF-8 with a header row."); }
  const headers = (parsed.shift() || []).map((value) => value.trim());
  if (!headers.length || headers.length > 64 || headers.some((header) => !header || header.length > 150)
    || new Set(headers.map((header) => header.normalize("NFKC").toLowerCase())).size !== headers.length) {
    return error(400, "Use 1–64 unique, nonempty column headers (up to 150 characters each).");
  }
  const records: Record<string, unknown>[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const values = parsed[i];
    if (!values.some((value) => value.trim())) continue;
    if (values.length !== headers.length) return error(400, `CSV row ${i + 2} has a different number of columns than the header.`);
    if (values.some((value) => value.length > 1000)) return error(400, `CSV row ${i + 2} contains a cell longer than 1,000 characters.`);
    records.push({ row: i + 2, values: Object.fromEntries(headers.map((header, index) => [header, values[index].trim()])) });
    if (records.length > maxCsvRows) return error(400, "Import up to 1,000 rows at a time.");
  }
  if (!records.length) return error(400, "The CSV needs at least one medicine row.");
  const now = new Date();
  const { error: deleteError } = await db.from("pharmacies_stockimport").delete().eq("pharmacy_id", member.pharmacy.id)
    .lt("expires_at", now.toISOString()).neq("state", "applied");
  if (deleteError) throw deleteError;
  const filename = file.name.replaceAll("\\", "/").split("/").at(-1)!.slice(0, 200);
  const { data: batch, error: insertError } = await db.from("pharmacies_stockimport").insert({
    pharmacy_id: member.pharmacy.id, actor_id: customer.id, filename, headers, records, row_count: records.length,
    expires_at: new Date(now.getTime() + 30 * 60 * 1000).toISOString(), state: "uploaded", version: 1,
  }).select("id,filename,headers,records,row_count,expires_at").single();
  if (insertError) throw insertError;
  const storedRecords = batch.records as Record<string, unknown>[];
  return json({ id: batch.id, filename: batch.filename, headers: batch.headers, sample: storedRecords.slice(0, 3).map((row) => row.values), row_count: batch.row_count, expires_at: batch.expires_at }, 201);
}

function normalized(value: unknown) { return String(value ?? "").normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean).join(" "); }
function previewData(batch: Record<string, unknown>) {
  return { id: String(batch.id), filename: batch.filename, version: batch.version, row_count: batch.row_count, valid_count: Number(batch.row_count) - Number(batch.error_count), error_count: batch.error_count, rows: batch.preview, expires_at: batch.expires_at };
}

async function previewStockCsv(db: SupabaseClient, customer: Customer, req: Request, id: string) {
  const member = await memberFor(db, customer.id);
  if (!isMemberContext(member)) return member;
  const config = await ensureStockSettings(db, String(member.pharmacy.id));
  if (config.method !== "csv") return error(400, "The branch owner must enable CSV imports in Stock settings first.");
  const { body } = await bodyAndFile(req);
  let batchResult = await db.from("pharmacies_stockimport").select("*").eq("id", id).eq("pharmacy_id", member.pharmacy.id).eq("actor_id", customer.id).maybeSingle();
  if (batchResult.error) throw batchResult.error;
  let batch = batchResult.data as Record<string, unknown> | null;
  if (!batch) return error(400, "This import is not available to this account.");
  if (batch.state !== "applied" && new Date(String(batch.expires_at)).getTime() <= Date.now()) return error(409, "This import expired. Upload the file again.");
  if (batch.state === "applied") return error(409, "This file was already imported. Upload a new file to make further changes.");
  let mapping: Record<string, string>;
  try { mapping = cleanMapping(body.mapping, batch.headers as string[]); }
  catch (e) { return error(400, e instanceof Error ? e.message : "Invalid column mapping."); }
  const { data: medicines, error: medicinesError } = await db.from("administration_medicinerequest").select("id,name,strength,form,unit,status")
    .eq("pharmacy_id", member.pharmacy.id).eq("status", "Approved");
  if (medicinesError) throw medicinesError;
  const approvedIds = (medicines || []).map((row: Record<string, unknown>) => row.id);
  const inventoryResult = approvedIds.length
    ? await db.from("pharmacies_inventory").select("medicine_id,price,stock,reserved,low_stock,available,version").in("medicine_id", approvedIds)
    : { data: [], error: null };
  const inventoryRows = inventoryResult.data;
  const inventoryError = inventoryResult.error;
  if (inventoryError) throw inventoryError;
  const byId = new Map((medicines || []).map((row: Record<string, unknown>) => [String(row.id), row]));
  const byName = new Map<string, Record<string, unknown>[]>();
  for (const medicine of medicines || []) {
    const key = normalized(medicine.name);
    byName.set(key, [...(byName.get(key) || []), medicine]);
  }
  const inventory = new Map((inventoryRows || []).map((row: Record<string, unknown>) => [String(row.medicine_id), row]));
  const plan: Record<string, unknown>[] = [];
  const preview: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const record of (batch.records as Record<string, unknown>[])) {
    const recordValues = record.values as Record<string, string>;
    const values = Object.fromEntries(Object.entries(mapping).map(([field, column]) => [field, recordValues[column] || ""]));
    const row: Record<string, unknown> = { row: record.row, medicine: values.name || values.medicine_id || "Unmatched medicine" };
    try {
      let medicine: Record<string, unknown> | undefined;
      if (values.medicine_id) {
        medicine = byId.get(values.medicine_id.toLowerCase());
        if (!medicine) throw new Error("Medicine ID must belong to an approved medicine in this branch.");
      } else {
        let candidates = byName.get(normalized(values.name)) || [];
        for (const field of ["strength", "form", "unit"]) if (values[field]) candidates = candidates.filter((m) => normalized(m[field]) === normalized(values[field]));
        if (candidates.length !== 1) throw new Error("No unique approved match. Use a medicine ID, or match name, strength, form, and unit. New medicines need approval first.");
        medicine = candidates[0];
      }
      const medicineId = String(medicine!.id);
      row.medicine = `${medicine!.name} · ${medicine!.strength} · ${medicine!.form} · ${medicine!.unit}`;
      if (seen.has(medicineId)) throw new Error("Duplicate medicine in this file. Keep one stock count per medicine.");
      seen.add(medicineId);
      const old = inventory.get(medicineId);
      const stockValue = values.stock;
      const lowStockValue = values.low_stock || (old ? String(old.low_stock) : "10");
      const priceValue = values.price || (old ? String(old.price) : "");
      if (!/^\d+$/.test(String(stockValue))) throw new Error("Stock must be a whole number, without separators.");
      if (!/^\d+$/.test(String(lowStockValue))) throw new Error("Low stock must be a whole number, without separators.");
      const stock = Number(stockValue); const lowStock = Number(lowStockValue); const price = Number(priceValue);
      if (stock < 0 || stock > 1_000_000 || lowStock < 0 || lowStock > 1_000_000) throw new Error("Stock and low-stock values must be whole numbers up to 1,000,000.");
      if (!priceValue || !Number.isFinite(price) || price < 0 || price > 9_999_999_999.99 || !/^\d+(?:\.\d{1,2})?$/.test(String(priceValue))) throw new Error("Price must be a nonnegative amount with up to two decimal places.");
      let available = values.available || String(old ? old.available : true);
      if (typeof available !== "boolean") {
        const normalizedBool = String(available).toLowerCase();
        if (["true", "1", "yes", "y", "on"].includes(normalizedBool)) available = true;
        else if (["false", "0", "no", "n", "off"].includes(normalizedBool)) available = false;
        else throw new Error("Available must be true or false.");
      }
      const reserved = Number(old?.reserved || 0);
      if (stock < reserved) throw new Error(`Physical stock cannot be below the ${reserved} units reserved for orders.`);
      row.old_stock = old ? old.stock : null;
      row.stock = stock; row.reserved = reserved; row.available_stock = available ? stock - reserved : 0;
      row.old_price = old ? String(old.price) : null; row.price = price.toFixed(2); row.low_stock = lowStock; row.available = available;
      plan.push({ medicine_id: medicineId, version: old ? Number(old.version) : 0, stock, price: price.toFixed(2), low_stock: lowStock, available });
    } catch (e) {
      row.error = e instanceof Error ? e.message : "The row is invalid.";
    }
    preview.push(row);
  }
  const errorCount = preview.filter((row) => Object.hasOwn(row, "error")).length;
  const nextVersion = Number(batch.version) + 1;
  const { data: updated, error: updateError } = await db.from("pharmacies_stockimport").update({ mapping, preview, plan, error_count: errorCount, version: nextVersion, state: "previewed" })
    .eq("id", id).eq("version", batch.version).eq("state", "uploaded").select("*").maybeSingle();
  if (updateError) throw updateError;
  if (!updated) return error(409, "This import changed. Refresh and preview it again.");
  batch = updated as Record<string, unknown>;
  return json(previewData(batch));
}

async function confirmStockCsv(db: SupabaseClient, customer: Customer, req: Request, id: string) {
  const member = await memberFor(db, customer.id);
  if (!isMemberContext(member)) return member;
  const config = await ensureStockSettings(db, String(member.pharmacy.id));
  if (config.method !== "csv") return error(400, "The branch owner must enable CSV imports in Stock settings first.");
  const { body } = await bodyAndFile(req);
  const version = Number(body.version);
  if (!Number.isInteger(version) || version < 1) return error(400, "Supply the preview version.");
  const { data: batch, error: batchError } = await db.from("pharmacies_stockimport").select("id,filename,row_count")
    .eq("id", id).eq("pharmacy_id", member.pharmacy.id).eq("actor_id", customer.id).maybeSingle();
  if (batchError) throw batchError;
  if (!batch) return error(400, "This import is not available to this account.");
  const [auditNote, auditPayload] = await Promise.all([
    encryptText(`${batch.row_count} medicines from ${batch.filename}`),
    encryptJson({ rows: batch.row_count }),
  ]);
  const { data: result, error: rpcError } = await db.rpc("medifind_confirm_stock_import", {
    p_batch_id: id, p_pharmacy_id: member.pharmacy.id, p_actor_id: customer.id, p_version: version,
    p_now: new Date().toISOString(), p_audit_note: auditNote, p_audit_payload: auditPayload,
  });
  if (rpcError) {
    const status = rpcError.code === "40001" ? 409 : rpcError.code === "22023" ? 400 : 503;
    return error(status, status === 503 ? "The stock import could not be completed." : rpcError.message);
  }
  const data = result as Record<string, unknown>;
  return json({ imported: data.imported, already_applied: data.already_applied, settings: await stockSettingsData(db, member) });
}

async function pharmacyPrescriptions(db: SupabaseClient, customer: Customer, member: MemberContext) {
  const { data: reviews, error: reviewError } = await db.from("pharmacies_prescriptionreview").select("*")
    .eq("pharmacy_id", member.pharmacy.id).neq("status", "draft").order("id", { ascending: false });
  if (reviewError) throw reviewError;
  const rows = reviews || [];
  if (!rows.length) return json([]);
  const prescriptionIds = [...new Set(rows.map((row: Record<string, unknown>) => Number(row.prescription_id)))];
  const reviewerIds = [...new Set(rows.filter((row: Record<string, unknown>) => row.reviewer_id).map((row: Record<string, unknown>) => Number(row.reviewer_id)))];
  const [prescriptions, reviewers] = await Promise.all([
    db.from("customer_data_customerprescription").select("id,external_id,data,file,original_filename,owner_id").in("id", prescriptionIds),
    reviewerIds.length ? db.from("accounts_customer").select("id,full_name").in("id", reviewerIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (prescriptions.error || reviewers.error) throw prescriptions.error || reviewers.error;
  const owners = [...new Set((prescriptions.data || []).map((row: Record<string, unknown>) => Number(row.owner_id)))];
  const { data: ownerRows, error: ownerError } = owners.length ? await db.from("accounts_customer").select("id,full_name").in("id", owners) : { data: [], error: null };
  if (ownerError) throw ownerError;
  const prescriptionById = new Map((prescriptions.data || []).map((row: Record<string, unknown>) => [Number(row.id), row]));
  const reviewerById = new Map((reviewers.data || []).map((row: Record<string, unknown>) => [Number(row.id), row.full_name]));
  const ownerById = new Map((ownerRows || []).map((row: Record<string, unknown>) => [Number(row.id), row.full_name]));
  let medicineNames = new Map<string, Record<string, unknown>>();
  if (member.member.verified_pharmacist) {
    const { data: medicines, error: medicineError } = await db.from("administration_medicinerequest")
      .select("name,generic,strength,form,unit,prescription").eq("status", "Approved");
    if (medicineError) throw medicineError;
    for (const medicine of medicines || []) medicineNames.set(await publicId(medicine), medicine);
  }
  const result = [];
  for (const row of rows) {
    const prescription = prescriptionById.get(Number(row.prescription_id));
    if (!prescription) continue;
    const data = await decryptJson(prescription.data) as Record<string, unknown>;
    let requested = member.member.verified_pharmacist && Array.isArray(data.requested) ? data.requested : [];
    if (member.member.verified_pharmacist) {
      requested = requested.map((line: unknown) => {
        if (!line || typeof line !== "object" || Array.isArray(line)) return line;
        const value = line as Record<string, unknown>;
        const medicine = medicineNames.get(String(value.medicineId));
        return medicine ? { ...value, name: medicine.name, strength: medicine.strength, form: medicine.form, unit: medicine.unit } : line;
      });
    }
    result.push({
      id: row.id, reference: prescription.external_id, customer: ownerById.get(Number(prescription.owner_id)) || "",
      status: row.status, requested,
      approved: member.member.verified_pharmacist ? await decryptJson(row.approved) : [],
      note: await decryptText(row.note), version: row.version, revision: row.revision,
      file_name: prescription.original_filename, reviewer: reviewerById.get(Number(row.reviewer_id)) || "", reviewed_at: row.reviewed_at,
    });
  }
  return json(result, 200, { "Cache-Control": "private, no-store" });
}

async function pharmacyPrescriptionFile(db: SupabaseClient, member: MemberContext, id: number) {
  if (!member.member.verified_pharmacist) return error(403, "Only verified pharmacists can open prescription files.");
  const { data: review, error: reviewError } = await db.from("pharmacies_prescriptionreview").select("id,prescription_id")
    .eq("id", id).eq("pharmacy_id", member.pharmacy.id).neq("status", "draft").maybeSingle();
  if (reviewError) throw reviewError;
  if (!review) return error(404, "Not found.");
  const { data: prescription, error: prescriptionError } = await db.from("customer_data_customerprescription")
    .select("file,original_filename").eq("id", review.prescription_id).maybeSingle();
  if (prescriptionError) throw prescriptionError;
  if (!prescription?.file) return error(404, "Not found.");
  return await pharmacyFile(db, String(prescription.file), String(prescription.original_filename || "prescription"));
}

async function decidePharmacyPrescription(db: SupabaseClient, customer: Customer, member: MemberContext, req: Request, id: number) {
  if (!member.member.verified_pharmacist) return error(403, "Prescription decisions require a verified pharmacist account.");
  const { body } = await bodyAndFile(req);
  const version = Number(body.version);
  const outcome = typeof body.status === "string" ? body.status : "";
  const note = typeof body.note === "string" ? body.note : "";
  const approvedInput = Array.isArray(body.approved) ? body.approved : [];
  if (!Number.isInteger(version) || version < 1 || note.length > 1000) return error(400, "Enter valid prescription review details.");
  if (!["approved", "partially_approved", "rejected", "needs_clearer_photo"].includes(outcome)) return error(400, "Choose a prescription review outcome.");
  if (outcome !== "approved" && !note.trim()) return error(400, "Enter a review reason.");
  const { data: review, error: reviewError } = await db.from("pharmacies_prescriptionreview").select("*")
    .eq("id", id).eq("pharmacy_id", member.pharmacy.id).maybeSingle();
  if (reviewError) throw reviewError;
  if (!review) return error(404, "Prescription review not found.");
  if (Number(review.version) !== version || review.status !== "pending") return error(409, "This prescription has changed or has already been reviewed.");
  const lines = outcome === "approved" || outcome === "partially_approved" ? approvedInput : [];
  if ((outcome === "approved" || outcome === "partially_approved") && !lines.length) return error(400, "Identify at least one medicine and approved quantity.");
  const { data: prescription, error: prescriptionError } = await db.from("customer_data_customerprescription")
    .select("id,external_id,data,file,owner_id").eq("id", review.prescription_id).maybeSingle();
  if (prescriptionError) throw prescriptionError;
  if (!prescription?.file) return error(400, "The prescription file is missing. Request a replacement.");
  const { data: file, error: fileError } = await db.storage.from("medifind-private").download(String(prescription.file));
  if (fileError || !file) return error(400, "The prescription file is missing. Request a replacement.");
  const { data: medicines, error: medicinesError } = await db.from("administration_medicinerequest").select("id,name,generic,strength,form,unit,prescription")
    .eq("pharmacy_id", member.pharmacy.id).eq("status", "Approved");
  if (medicinesError) throw medicinesError;
  const medicineIds = (medicines || []).map((medicine: Record<string, unknown>) => String(medicine.id));
  const { data: inventoryRows, error: inventoryError } = medicineIds.length
    ? await db.from("pharmacies_inventory").select("medicine_id,stock,reserved,available").in("medicine_id", medicineIds)
    : { data: [], error: null };
  if (inventoryError) throw inventoryError;
  const inventories = new Map((inventoryRows || []).map((row: Record<string, unknown>) => [String(row.medicine_id), row]));
  const medicinePublicIds = new Map<string, { medicine: Record<string, unknown>; inventory: Record<string, unknown> }>();
  for (const medicine of medicines || []) {
    const inventory = inventories.get(String(medicine.id));
    if (inventory) medicinePublicIds.set(await publicId(medicine), { medicine, inventory });
  }
  const seen = new Set<string>();
  const approved = [];
  for (const raw of lines) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return error(400, "Approved medicines must be distinct, listed, and in stock.");
    const line = raw as Record<string, unknown>;
    const medicineId = typeof line.medicineId === "string" ? line.medicineId : "";
    const quantity = Number(line.quantity);
    const match = medicinePublicIds.get(medicineId);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100 || seen.has(medicineId) || !match
      || match.inventory.available !== true || quantity > Number(match.inventory.stock) - Number(match.inventory.reserved)) {
      return error(400, "Approved medicines must be distinct, listed, and in stock.");
    }
    seen.add(medicineId);
    approved.push({ medicineId, quantity });
  }
  const updatedAt = Date.now();
  const currentData = await decryptJson(prescription.data) as Record<string, unknown>;
  const nextData = { ...currentData, status: outcome, approved, note, managed: true, updatedAt };
  const [approvedEncrypted, noteEncrypted, dataEncrypted, auditNote, auditPayload] = await Promise.all([
    encryptJson(approved), encryptText(note), encryptJson(nextData), encryptText(note),
    encryptJson({ revision: review.revision, approved, file: prescription.file }),
  ]);
  const { error: rpcError } = await db.rpc("medifind_review_prescription", {
    p_review_id: id, p_pharmacy_id: member.pharmacy.id, p_actor_id: customer.id, p_version: version,
    p_status: outcome, p_approved: approvedEncrypted, p_note: noteEncrypted,
    p_prescription_data: dataEncrypted, p_updated_at: new Date(updatedAt).toISOString(),
    p_owner_id: prescription.owner_id, p_external_id: prescription.external_id,
    p_event_marker: `${review.revision}:${updatedAt}`, p_audit_note: auditNote, p_audit_payload: auditPayload,
  });
  if (rpcError) {
    const status = rpcError.code === "40001" ? 409 : rpcError.code === "P0002" ? 404 : rpcError.code === "22023" ? 400 : 503;
    return error(status, status === 503 ? "The prescription review could not be saved." : rpcError.message);
  }
  return json({ status: outcome });
}

async function pharmacyOrderData(db: SupabaseClient, row: Record<string, unknown>) {
  const { data: order, error: orderError } = await db.from("customer_data_customerorder")
    .select("id,external_id,data,created_at,updated_at").eq("id", row.order_id).maybeSingle();
  if (orderError) throw orderError;
  if (!order) throw new Error("Order record is missing.");
  const { data: deliveries, error: deliveryError } = await db.from("riders_riderdelivery").select("id,status,rider_id,created_at")
    .eq("order_id", row.order_id).order("created_at", { ascending: false }).limit(1);
  if (deliveryError) throw deliveryError;
  const delivery = deliveries?.[0];
  let rider = null;
  if (delivery) {
    const { data: profile, error: profileError } = await db.from("riders_riderprofile").select("user_id").eq("id", delivery.rider_id).maybeSingle();
    if (profileError) throw profileError;
    if (profile) {
      const { data: user, error: userError } = await db.from("accounts_customer").select("full_name").eq("id", profile.user_id).maybeSingle();
      if (userError) throw userError;
      rider = { name: user?.full_name || "", status: delivery.status, id: String(delivery.id) };
    }
  }
  return { id: row.id, version: row.version, reservation: row.reservation, data: order.data, rider };
}

async function pharmacyOrders(db: SupabaseClient, customer: Customer, member: MemberContext) {
  const { data: rows, error: rowsError } = await db.from("pharmacies_pharmacyorder").select("id,version,reservation,order_id")
    .eq("pharmacy_id", member.pharmacy.id).order("created_at", { ascending: false });
  if (rowsError) throw rowsError;
  const result = [];
  for (const row of rows || []) result.push(await pharmacyOrderData(db, row));
  return json(result, 200, { "Cache-Control": "private, no-store" });
}

async function availableRiders(db: SupabaseClient, customer: Customer) {
  const member = await memberFor(db, customer.id);
  if (!isMemberContext(member)) return member;
  const { data: riders, error: ridersError } = await db.from("riders_riderprofile").select("id,user_id,vehicle")
    .eq("approved", true).eq("available", true).order("id");
  if (ridersError) throw ridersError;
  const userIds = [...new Set((riders || []).map((row: Record<string, unknown>) => Number(row.user_id)))];
  const { data: users, error: usersError } = userIds.length
    ? await db.from("accounts_customer").select("id,full_name,is_active").in("id", userIds)
    : { data: [], error: null };
  if (usersError) throw usersError;
  const usersById = new Map((users || []).map((row: Record<string, unknown>) => [Number(row.id), row]));
  return json((riders || []).filter((row: Record<string, unknown>) => usersById.get(Number(row.user_id))?.is_active === true)
    .map((row: Record<string, unknown>) => ({ id: row.id, name: usersById.get(Number(row.user_id))?.full_name || "", vehicle: row.vehicle })));
}

async function orderAction(db: SupabaseClient, customer: Customer, member: MemberContext, req: Request, orderId: number, undo: boolean) {
  const { body } = await bodyAndFile(req);
  const version = Number(body.version);
  const note = typeof body.note === "string" ? body.note : "";
  const expectedStatus = typeof body.expected_status === "string" ? body.expected_status : "";
  const status = typeof body.status === "string" ? body.status : "";
  if (!Number.isInteger(version) || version < 1 || note.length > 1000) return error(400, "Enter valid order action details.");
  if (!undo && status === "cancelled") return error(400, "Use rejection for pharmacy-declined orders.");
  let undoNote = "";
  if (undo) {
    const { data: managed, error: managedError } = await db.from("pharmacies_pharmacyorder").select("order_id")
      .eq("id", orderId).eq("pharmacy_id", member.pharmacy.id).maybeSingle();
    if (managedError) throw managedError;
    if (managed) {
      const { data: order, error: orderError } = await db.from("customer_data_customerorder").select("data")
        .eq("id", managed.order_id).maybeSingle();
      if (orderError) throw orderError;
      const events = Array.isArray(order?.data?.events) ? order.data.events as Record<string, unknown>[] : [];
      const previous = events.length >= 2 ? String(events.at(-2)?.status || "") : "";
      undoNote = `${expectedStatus} -> ${previous}`;
    }
  }
  const [auditNote, auditPayload] = await Promise.all([encryptText(undo ? undoNote : note), encryptJson({})]);
  const result = undo
    ? await db.rpc("medifind_pharmacy_order_undo", {
      p_pharmacy_order_id: orderId, p_pharmacy_id: member.pharmacy.id, p_actor_id: customer.id, p_version: version,
      p_expected_status: expectedStatus, p_now_ms: Date.now(), p_audit_note: auditNote, p_audit_payload: auditPayload,
    })
    : await db.rpc("medifind_pharmacy_order_action", {
      p_pharmacy_order_id: orderId, p_pharmacy_id: member.pharmacy.id, p_actor_id: customer.id, p_version: version,
      p_status: status, p_note: note, p_now_ms: Date.now(), p_audit_note: auditNote, p_audit_payload: auditPayload,
    });
  if (result.error) {
    const statusCode = result.error.code === "40001" ? 409 : result.error.code === "P0002" ? 404 : result.error.code === "22023" ? 400 : 503;
    return error(statusCode, statusCode === 503 ? "The order could not be updated." : result.error.message);
  }
  const { data: managed, error: findError } = await db.from("pharmacies_pharmacyorder").select("id,version,reservation,order_id")
    .eq("id", orderId).eq("pharmacy_id", member.pharmacy.id).maybeSingle();
  if (findError) throw findError;
  return managed ? json(await pharmacyOrderData(db, managed)) : error(404, "Order not found.");
}

async function handoffOrder(db: SupabaseClient, customer: Customer, member: MemberContext, req: Request, orderId: number) {
  const { body } = await bodyAndFile(req);
  const version = Number(body.version);
  const riderId = Number(body.rider_id);
  if (!Number.isInteger(version) || version < 1 || !Number.isInteger(riderId) || riderId < 1) return error(400, "Choose an available rider and refresh the order.");
  const { data: rider, error: riderError } = await db.from("riders_riderprofile").select("id,user_id")
    .eq("id", riderId).eq("approved", true).eq("available", true).maybeSingle();
  if (riderError) throw riderError;
  if (!rider) return error(400, "Choose an available approved rider.");
  const { data: riderUser, error: userError } = await db.from("accounts_customer").select("full_name,is_active")
    .eq("id", rider.user_id).maybeSingle();
  if (userError) throw userError;
  if (!riderUser?.is_active) return error(400, "Choose an available approved rider.");
  const [auditNote, auditPayload] = await Promise.all([encryptText(String(riderUser.full_name || "")), encryptJson({})]);
  const { error: rpcError } = await db.rpc("medifind_assign_rider", {
    p_pharmacy_order_id: orderId, p_pharmacy_id: member.pharmacy.id, p_actor_id: customer.id, p_version: version,
    p_rider_id: riderId, p_now: new Date().toISOString(), p_audit_note: auditNote, p_audit_payload: auditPayload,
  });
  if (rpcError) {
    const statusCode = rpcError.code === "40001" ? 409 : rpcError.code === "P0002" ? 404 : rpcError.code === "22023" ? 400 : 503;
    return error(statusCode, statusCode === 503 ? "The rider assignment could not be saved." : rpcError.message);
  }
  const { data: managed, error: findError } = await db.from("pharmacies_pharmacyorder").select("id,version,reservation,order_id")
    .eq("id", orderId).eq("pharmacy_id", member.pharmacy.id).maybeSingle();
  if (findError) throw findError;
  return managed ? json(await pharmacyOrderData(db, managed)) : error(404, "Order not found.");
}

export async function handlePharmacy(db: SupabaseClient, req: Request, route: string, customer: Customer, routedUrl: URL): Promise<Response | null> {
  if (!route.startsWith("/api/pharmacy/")) return null;
  if (!customer.is_active) return error(403, "This account is inactive.");
  try {
    if (route === "/api/pharmacy/me/") {
      if (req.method === "GET") {
        const member = await memberFor(db, customer.id, false);
        if (!isMemberContext(member)) {
          if (member.status === 403) return json({ application: null, role: null, can_review: false });
          return member;
        }
        return json({ application: await applicationData(db, member.pharmacy), role: member.member.role,
          can_review: member.member.verified_pharmacist === true && member.pharmacy.status === "Approved" }, 200, { "Cache-Control": "private, no-store" });
      }
      if (req.method === "POST") return await saveApplication(db, customer, req);
      if (req.method === "PATCH") return await updateApplication(db, customer, req);
      return error(405, "Method not allowed.");
    }
    if (route === "/api/pharmacy/application/submit/" && req.method === "POST") return await submitApplication(db, customer);
    if (route === "/api/pharmacy/documents/" && req.method === "POST") {
      const member = await memberFor(db, customer.id, false);
      if (!isMemberContext(member)) return member;
      const { body, form } = await bodyAndFile(req);
      return await uploadDocument(db, member, customer, form, body.kind);
    }
    const ownDocument = route.match(/^\/api\/pharmacy\/documents\/(\d+)\/$/);
    if (ownDocument && req.method === "GET") {
      const member = await memberFor(db, customer.id, false);
      return isMemberContext(member) ? await pharmacyDocument(db, member, Number(ownDocument[1])) : member;
    }
    if (route === "/api/pharmacy/open/" && req.method === "POST") return await setPharmacyFlag(db, customer, req, "is_open");
    if (route === "/api/pharmacy/accept-orders/" && req.method === "POST") return await setPharmacyFlag(db, customer, req, "accepts_orders");
    if (route === "/api/pharmacy/medicines/") return await pharmacyMedicines(db, customer, req);
    const inventory = route.match(/^\/api\/pharmacy\/inventory\/([0-9a-f-]{36})\/$/i);
    if (inventory && req.method === "POST") return await updateInventory(db, customer, inventory[1], req);
    if (route === "/api/pharmacy/team/" && req.method === "GET") {
      const member = await memberFor(db, customer.id, false);
      return isMemberContext(member) ? json(await listTeam(db, member)) : member;
    }
    if (route === "/api/pharmacy/activity/" && req.method === "GET") {
      const member = await memberFor(db, customer.id, false);
      return isMemberContext(member) ? await pharmacyActivity(db, customer, member) : member;
    }
    if (route === "/api/pharmacy/prescriptions/" && req.method === "GET") {
      const member = await memberFor(db, customer.id);
      return isMemberContext(member) ? await pharmacyPrescriptions(db, customer, member) : member;
    }
    const prescriptionReview = route.match(/^\/api\/pharmacy\/prescriptions\/(\d+)\/review\/$/);
    if (prescriptionReview && req.method === "POST") {
      const member = await memberFor(db, customer.id);
      return isMemberContext(member) ? await decidePharmacyPrescription(db, customer, member, req, Number(prescriptionReview[1])) : member;
    }
    const prescriptionFileMatch = route.match(/^\/api\/pharmacy\/prescriptions\/(\d+)\/file\/$/);
    if (prescriptionFileMatch && req.method === "GET") {
      const member = await memberFor(db, customer.id);
      return isMemberContext(member) ? await pharmacyPrescriptionFile(db, member, Number(prescriptionFileMatch[1])) : member;
    }
    if (route === "/api/pharmacy/orders/" && req.method === "GET") {
      const member = await memberFor(db, customer.id);
      return isMemberContext(member) ? await pharmacyOrders(db, customer, member) : member;
    }
    if (route === "/api/pharmacy/riders/" && req.method === "GET") return await availableRiders(db, customer);
    const orderActionMatch = route.match(/^\/api\/pharmacy\/orders\/(\d+)\/(action|undo|handoff)\/$/);
    if (orderActionMatch && req.method === "POST") {
      const member = await memberFor(db, customer.id);
      if (!isMemberContext(member)) return member;
      const orderId = Number(orderActionMatch[1]);
      if (orderActionMatch[2] === "action") return await orderAction(db, customer, member, req, orderId, false);
      if (orderActionMatch[2] === "undo") return await orderAction(db, customer, member, req, orderId, true);
      return await handoffOrder(db, customer, member, req, orderId);
    }
    if (route === "/api/pharmacy/stock/settings/") return await stockSettings(db, customer, req);
    if (route === "/api/pharmacy/stock/template/" && req.method === "GET") return await stockTemplate(db, customer);
    if (route === "/api/pharmacy/stock/imports/" && req.method === "POST") return await uploadStockCsv(db, customer, req);
    const stockPreview = route.match(/^\/api\/pharmacy\/stock\/imports\/([0-9a-f-]{36})\/preview\/$/i);
    if (stockPreview && req.method === "POST") return await previewStockCsv(db, customer, req, stockPreview[1]);
    const stockConfirm = route.match(/^\/api\/pharmacy\/stock\/imports\/([0-9a-f-]{36})\/confirm\/$/i);
    if (stockConfirm && req.method === "POST") return await confirmStockCsv(db, customer, req, stockConfirm[1]);
    if (route.startsWith("/api/pharmacy/invitations/")) {
      if (route === "/api/pharmacy/invitations/" && req.method === "GET") return await listInvitations(db, customer, routedUrl);
      if (route === "/api/pharmacy/invitations/" && req.method === "POST") return await createInvitation(db, customer, req);
      const accept = route.match(/^\/api\/pharmacy\/invitations\/([^/]+)\/accept\/$/i);
      if (accept && req.method === "POST") return await acceptInvitation(db, customer, req, accept[1]);
      const cancel = route.match(/^\/api\/pharmacy\/invitations\/([0-9a-f-]{36})\/cancel\/$/i);
      if (cancel && req.method === "POST") return await cancelInvitation(db, customer, cancel[1]);
    }
    return error(404, "Pharmacy API route not found.");
  } catch (err) {
    console.error("MediFind pharmacy route failed", err);
    return error(503, "The pharmacy service is temporarily unavailable.");
  }
}
