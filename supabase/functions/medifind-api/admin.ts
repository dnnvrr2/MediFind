import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { encryptJson, encryptText } from "./fernet.ts";

type Customer = { id: number; email: string; is_staff: boolean; is_active: boolean };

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

function mutationError(error: { code?: string; message?: string }) {
  const status = error.code === "P0002" ? 404
    : error.code === "40001" ? 409
    : error.code === "42501" ? 403
    : error.code === "22023" ? 400
    : 503;
  const detail = status === 503 ? "The administration service is temporarily unavailable." : error.message || "The request could not be completed.";
  return json({ detail }, status);
}

function point(row: Record<string, unknown>, verified: boolean) {
  const latitude = row.latitude;
  const longitude = row.longitude;
  if (latitude === null || latitude === undefined || longitude === null || longitude === undefined) return null;
  if (verified && row.location_verified !== true) return null;
  return { lat: Number(latitude), lon: Number(longitude) };
}

function kindLabel(kind: string) {
  return kind === "FDA" ? "FDA license" : kind === "Business" ? "Business permit" : "Pharmacist credentials";
}

function fileSuffix(path: unknown) {
  const match = typeof path === "string" ? path.match(/\.[a-z0-9]{1,8}$/i) : null;
  return match ? match[0].toLowerCase() : "";
}

function eventData(row: Record<string, unknown>) {
  return {
    id: row.id,
    actor_email: row.actor_email,
    previous_status: row.previous_status,
    status: row.status,
    notes: row.notes,
    created_at: row.created_at,
  };
}

async function pharmacyRows(db: SupabaseClient, ids?: string[]) {
  let query = db.from("administration_pharmacyapplication").select("*").neq("status", "Archived").order("created_at", { ascending: false });
  if (ids) query = query.in("id", ids);
  const { data: rows, error } = await query;
  if (error) {
    console.error("MediFind administration pharmacy query failed", error);
    throw new Error("Administration pharmacy records could not be loaded.");
  }
  const rowIds = (rows || []).map((row: Record<string, unknown>) => String(row.id));
  if (!rowIds.length) return [];
  const [documents, history] = await Promise.all([
    db.from("administration_pharmacydocument").select("id,application_id,kind,file,created_at").in("application_id", rowIds),
    db.from("administration_reviewevent").select("id,pharmacy_id,actor_email,previous_status,status,notes,created_at").in("pharmacy_id", rowIds).order("created_at", { ascending: false }),
  ]);
  if (documents.error || history.error) {
    console.error("MediFind administration pharmacy details query failed", documents.error || history.error);
    throw new Error("Administration pharmacy details could not be loaded.");
  }
  const docsByApplication = new Map<string, Record<string, unknown>[]>();
  for (const doc of documents.data || []) {
    const appId = String(doc.application_id);
    const list = docsByApplication.get(appId) || [];
    list.push({
      id: doc.id,
      kind: doc.kind,
      name: kindLabel(String(doc.kind)),
      created_at: doc.created_at,
      file_name: kindLabel(String(doc.kind)) + fileSuffix(doc.file),
    });
    docsByApplication.set(appId, list);
  }
  const eventsByPharmacy = new Map<string, Record<string, unknown>[]>();
  for (const event of history.data || []) {
    const id = String(event.pharmacy_id);
    const list = eventsByPharmacy.get(id) || [];
    list.push(eventData(event));
    eventsByPharmacy.set(id, list);
  }
  return (rows || []).map((row: Record<string, unknown>) => ({
    id: row.id,
    name: row.name,
    address: row.address,
    applicant: row.applicant,
    email: row.email,
    phone: row.phone,
    status: row.status,
    notes: row.notes,
    version: row.version,
    created_at: row.created_at,
    documents: docsByApplication.get(String(row.id)) || [],
    history: eventsByPharmacy.get(String(row.id)) || [],
    point: point(row, true),
    submitted_point: point(row, false),
    contact_numbers: row.contact_numbers,
    hours: row.hours,
    opening_schedule: row.opening_schedule,
  }));
}

async function medicineRows(db: SupabaseClient, ids?: string[]) {
  let query = db.from("administration_medicinerequest").select("*").neq("status", "Archived").order("created_at", { ascending: false });
  if (ids) query = query.in("id", ids);
  const { data: rows, error } = await query;
  if (error) {
    console.error("MediFind administration medicine query failed", error);
    throw new Error("Administration medicine records could not be loaded.");
  }
  const visibleRows = rows || [];
  if (!visibleRows.length) return [];
  const pharmacyIds = [...new Set(visibleRows.map((row: Record<string, unknown>) => String(row.pharmacy_id)))];
  const medicineIds = visibleRows.map((row: Record<string, unknown>) => String(row.id));
  const [pharmacies, events] = await Promise.all([
    db.from("administration_pharmacyapplication").select("id,name,status").in("id", pharmacyIds),
    db.from("administration_reviewevent").select("id,medicine_id,actor_email,previous_status,status,notes,created_at").in("medicine_id", medicineIds).order("created_at", { ascending: false }),
  ]);
  if (pharmacies.error || events.error) {
    console.error("MediFind administration medicine details query failed", pharmacies.error || events.error);
    throw new Error("Administration medicine details could not be loaded.");
  }
  const pharmaciesById = new Map((pharmacies.data || []).map((row: Record<string, unknown>) => [String(row.id), row]));
  const eventsByMedicine = new Map<string, Record<string, unknown>[]>();
  for (const event of events.data || []) {
    const id = String(event.medicine_id);
    const list = eventsByMedicine.get(id) || [];
    list.push(eventData(event));
    eventsByMedicine.set(id, list);
  }
  return visibleRows.filter((row: Record<string, unknown>) => pharmaciesById.get(String(row.pharmacy_id))?.status !== "Archived")
    .map((row: Record<string, unknown>) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      generic: row.generic,
      strength: row.strength,
      form: row.form,
      unit: row.unit,
      prescription: row.prescription,
      pharmacy: pharmaciesById.get(String(row.pharmacy_id))?.name || "",
      pharmacy_id: row.pharmacy_id,
      status: row.status,
      notes: row.notes,
      version: row.version,
      created_at: row.created_at,
      history: eventsByMedicine.get(String(row.id)) || [],
    }));
}

async function riderApplications(db: SupabaseClient, ids?: number[]) {
  let query = db.from("riders_riderapplication").select("*").order("submitted_at", { ascending: false });
  if (ids) query = query.in("id", ids);
  const { data: rows, error } = await query;
  if (error) throw error;
  if (!(rows || []).length) return [];
  const userIds = [...new Set((rows || []).map((row: Record<string, unknown>) => Number(row.user_id)))];
  const applicationIds = (rows || []).map((row: Record<string, unknown>) => Number(row.id));
  const [users, events] = await Promise.all([
    db.from("accounts_customer").select("id,email").in("id", userIds),
    db.from("riders_riderapplicationevent").select("id,application_id,status,notes,created_at").in("application_id", applicationIds).order("created_at", { ascending: true }),
  ]);
  if (users.error || events.error) throw users.error || events.error;
  const usersById = new Map((users.data || []).map((row: Record<string, unknown>) => [Number(row.id), row]));
  const eventsByApplication = new Map<number, Record<string, unknown>[]>();
  for (const event of events.data || []) {
    const id = Number(event.application_id);
    const list = eventsByApplication.get(id) || [];
    list.push({ id: event.id, status: event.status, notes: event.notes, created_at: event.created_at });
    eventsByApplication.set(id, list);
  }
  return (rows || []).map((row: Record<string, unknown>) => ({
    id: row.id,
    email: usersById.get(Number(row.user_id))?.email || "",
    full_name: row.full_name,
    phone: row.phone,
    vehicle: row.vehicle,
    plate_number: row.plate_number,
    service_area: row.service_area,
    status: row.status,
    notes: row.notes,
    version: row.version,
    submitted_at: row.submitted_at,
    reviewed_at: row.reviewed_at,
    history: eventsByApplication.get(Number(row.id)) || [],
  }));
}

async function pharmacistMembers(db: SupabaseClient) {
  const { data: members, error: memberError } = await db.from("pharmacies_pharmacymember")
    .select("id,user_id,pharmacy_id,role,verified_pharmacist,active")
    .eq("role", "pharmacist").order("id", { ascending: false });
  if (memberError) throw memberError;
  if (!members?.length) return [];

  const userIds = [...new Set(members.map((row: Record<string, unknown>) => Number(row.user_id)))];
  const pharmacyIds = [...new Set(members.map((row: Record<string, unknown>) => String(row.pharmacy_id)))];
  const [users, pharmacies] = await Promise.all([
    db.from("accounts_customer").select("id,email,full_name").in("id", userIds),
    db.from("administration_pharmacyapplication").select("id,name,status").in("id", pharmacyIds),
  ]);
  if (users.error || pharmacies.error) throw users.error || pharmacies.error;

  const userById = new Map((users.data || []).map((row: Record<string, unknown>) => [Number(row.id), row]));
  const pharmacyById = new Map((pharmacies.data || []).map((row: Record<string, unknown>) => [String(row.id), row]));
  return members.map((row: Record<string, unknown>) => {
    const user = userById.get(Number(row.user_id));
    const pharmacy = pharmacyById.get(String(row.pharmacy_id));
    return {
      id: Number(row.id),
      email: user?.email || "",
      name: user?.full_name || "",
      role: row.role,
      verified_pharmacist: row.verified_pharmacist === true,
      active: row.active === true,
      pharmacy_id: String(row.pharmacy_id),
      pharmacy: pharmacy?.name || "",
      pharmacy_status: pharmacy?.status || "Unknown",
    };
  }).filter((row: Record<string, unknown>) => row.pharmacy_status !== "Archived");
}

async function readBody(req: Request) {
  try {
    const body = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

async function pharmacyDocument(db: SupabaseClient, id: number) {
  const { data: document, error } = await db.from("administration_pharmacydocument")
    .select("id,kind,file,application_id").eq("id", id).maybeSingle();
  if (error) return json({ detail: "The document service is temporarily unavailable." }, 503);
  if (!document?.file || typeof document.file !== "string" || document.file.includes("..")) return json({ detail: "Not found." }, 404);
  const { data: pharmacy, error: pharmacyError } = await db.from("administration_pharmacyapplication")
    .select("status").eq("id", document.application_id).maybeSingle();
  if (pharmacyError) return json({ detail: "The document service is temporarily unavailable." }, 503);
  if (!pharmacy || pharmacy.status === "Archived") return json({ detail: "Not found." }, 404);
  const { data: file, error: fileError } = await db.storage.from("medifind-private").download(document.file);
  if (fileError || !file) return json({ detail: "Not found." }, 404);
  const filename = kindLabel(String(document.kind)) + fileSuffix(document.file);
  return new Response(file, {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": file.type || "application/octet-stream", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" },
  });
}

export async function handleAdministration(db: SupabaseClient, req: Request, route: string, customer: Customer): Promise<Response | null> {
  const adminRoute = route.startsWith("/api/administration/")
    || route === "/api/rider/applications/"
    || /^\/api\/rider\/applications\/\d+\/review\/$/.test(route);
  if (!adminRoute) return null;
  if (!customer.is_active || !customer.is_staff) return json({ detail: "You do not have permission to perform this action." }, 403);

  try {
    if (route === "/api/administration/pharmacies/" && req.method === "GET") {
      const rows = await pharmacyRows(db);
      return json(rows, 200, { "Cache-Control": "private, no-store" });
    }
    if (route === "/api/administration/medicines/" && req.method === "GET") {
      const rows = await medicineRows(db);
      return json(rows, 200, { "Cache-Control": "private, no-store" });
    }
    if (route === "/api/administration/pharmacists/" && req.method === "GET") {
      return json(await pharmacistMembers(db), 200, { "Cache-Control": "private, no-store" });
    }
    const pharmacistVerification = route.match(/^\/api\/administration\/pharmacists\/(\d+)\/verification\/$/);
    if (pharmacistVerification && req.method === "POST") {
      const body = await readBody(req);
      const verified = body.verified;
      const note = typeof body.note === "string" ? body.note.trim() : "";
      if (typeof verified !== "boolean" || note.length > 1000 || (verified && note.length < 6)) {
        return json({ detail: verified === true ? "Record the credentials checked (at least 6 characters)." : "Enter a short reason for revoking verification." }, 400);
      }
      if (!note) return json({ detail: "Enter a short reason for this verification change." }, 400);
      const encryptedNote = await encryptText(note);
      const encryptedPayload = await encryptJson({ verified, note });
      const { error } = await db.rpc("medifind_admin_verify_pharmacist", {
        p_member_id: Number(pharmacistVerification[1]),
        p_verified: verified,
        p_actor_id: customer.id,
        p_note: encryptedNote,
        p_payload: encryptedPayload,
      });
      if (error) return mutationError(error);
      const member = (await pharmacistMembers(db)).find((row: Record<string, unknown>) => Number(row.id) === Number(pharmacistVerification[1]));
      return member ? json(member) : json({ detail: "Updated pharmacist could not be loaded." }, 503);
    }
    const pharmacyReview = route.match(/^\/api\/administration\/pharmacies\/([0-9a-f-]{36})\/review\/$/i);
    const medicineReview = route.match(/^\/api\/administration\/medicines\/([0-9a-f-]{36})\/review\/$/i);
    if ((pharmacyReview || medicineReview) && req.method === "POST") {
      const body = await readBody(req);
      const version = Number(body.version);
      const notes = typeof body.notes === "string" ? body.notes : "";
      if (!Number.isInteger(version) || version < 1 || notes.length > 1000 || typeof body.status !== "string") {
        return json({ detail: "The review details are invalid." }, 400);
      }
      const { data, error } = await db.rpc("medifind_admin_review", {
        p_kind: pharmacyReview ? "pharmacy" : "medicine",
        p_entity_id: (pharmacyReview || medicineReview)![1],
        p_status: body.status,
        p_notes: notes,
        p_version: version,
        p_actor_id: customer.id,
        p_actor_email: customer.email,
      });
      if (error) return mutationError(error);
      const id = String((data as Record<string, unknown>)?.id || (pharmacyReview || medicineReview)![1]);
      const [row] = pharmacyReview ? await pharmacyRows(db, [id]) : await medicineRows(db, [id]);
      return row ? json(row) : json({ detail: "Updated record could not be loaded." }, 503);
    }
    const removeMatch = route.match(/^\/api\/administration\/pharmacies\/([0-9a-f-]{36})\/remove\/$/i);
    if (removeMatch && req.method === "DELETE") {
      const body = await readBody(req);
      const version = Number(body.version);
      if (!Number.isInteger(version) || version < 1) return json({ detail: "A valid record version is required." }, 400);
      const { error } = await db.rpc("medifind_admin_remove_pharmacy", {
        p_id: removeMatch[1], p_version: version, p_actor_id: customer.id, p_actor_email: customer.email,
      });
      return error ? mutationError(error) : new Response(null, { status: 204, headers: corsHeaders });
    }
    const locationMatch = route.match(/^\/api\/administration\/pharmacies\/([0-9a-f-]{36})\/location\/$/i);
    if (locationMatch && req.method === "POST") {
      const body = await readBody(req);
      const latitude = Number(body.latitude);
      const longitude = Number(body.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return json({ detail: "Enter valid map coordinates." }, 400);
      const { error } = await db.rpc("medifind_admin_set_location", {
        p_id: locationMatch[1], p_latitude: latitude, p_longitude: longitude, p_actor_id: customer.id, p_actor_email: customer.email,
      });
      if (error) return mutationError(error);
      const [row] = await pharmacyRows(db, [locationMatch[1]]);
      return row ? json(row) : json({ detail: "Updated pharmacy could not be loaded." }, 503);
    }
    const documentMatch = route.match(/^\/api\/administration\/documents\/(\d+)\/$/);
    if (documentMatch && req.method === "GET") return await pharmacyDocument(db, Number(documentMatch[1]));

    if (route === "/api/rider/applications/" && req.method === "GET") {
      return json(await riderApplications(db), 200, { "Cache-Control": "private, no-store" });
    }
    const riderReview = route.match(/^\/api\/rider\/applications\/(\d+)\/review\/$/);
    if (riderReview && req.method === "POST") {
      const body = await readBody(req);
      const version = Number(body.version);
      const notes = typeof body.notes === "string" ? body.notes : "";
      if (!Number.isInteger(version) || version < 1 || notes.length > 1000 || typeof body.status !== "string") return json({ detail: "The review details are invalid." }, 400);
      const { error } = await db.rpc("medifind_admin_review_rider", {
        p_application_id: Number(riderReview[1]), p_status: body.status, p_notes: notes, p_version: version, p_actor_id: customer.id,
      });
      if (error) return mutationError(error);
      const [row] = await riderApplications(db, [Number(riderReview[1])]);
      return row ? json(row) : json({ detail: "Updated application could not be loaded." }, 503);
    }
    return json({ detail: "Method not allowed." }, 405);
  } catch (error) {
    console.error("MediFind administration route failed", error);
    return json({ detail: "The administration service is temporarily unavailable." }, 503);
  }
}
