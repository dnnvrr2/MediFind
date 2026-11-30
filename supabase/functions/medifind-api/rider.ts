import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { encryptJson, encryptText } from "./fernet.ts";

type Customer = { id: number; email: string; full_name: string; first_name: string; last_name: string; phone: string; is_staff: boolean; is_active: boolean };
type RiderProfile = { id: number; approved: boolean; available: boolean; vehicle: string; user_id: number };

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
    const data = await req.json();
    return { body: data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {}, form: null };
  } catch { return { body: {}, form: null }; }
}

async function riderFor(db: SupabaseClient, customer: Customer): Promise<RiderProfile | Response> {
  if (!customer.is_active) return error(403, "Rider sign-in failed or this rider account is not approved.");
  const { data: profile, error: profileError } = await db.from("riders_riderprofile")
    .select("id,approved,available,vehicle,user_id").eq("user_id", customer.id).maybeSingle();
  if (profileError) return error(503, "The rider service is temporarily unavailable.");
  if (!profile?.approved) return error(403, "Rider sign-in failed or this rider account is not approved.");
  return profile as RiderProfile;
}
function isRiderProfile(value: RiderProfile | Response): value is RiderProfile { return !(value instanceof Response); }

async function riderApplicationData(db: SupabaseClient, application: Record<string, unknown>, email: string) {
  const { data: events, error: eventsError } = await db.from("riders_riderapplicationevent").select("id,status,notes,created_at")
    .eq("application_id", application.id).order("created_at", { ascending: true }).order("id");
  if (eventsError) throw eventsError;
  return {
    id: application.id, email, full_name: application.full_name, phone: application.phone, vehicle: application.vehicle,
    plate_number: application.plate_number, service_area: application.service_area, status: application.status,
    notes: application.notes, version: application.version, submitted_at: application.submitted_at,
    reviewed_at: application.reviewed_at, history: events || [],
  };
}

async function ownApplication(db: SupabaseClient, customer: Customer, req: Request) {
  if (req.method === "GET") {
    const [application, profile] = await Promise.all([
      db.from("riders_riderapplication").select("*").eq("user_id", customer.id).maybeSingle(),
      db.from("riders_riderprofile").select("approved").eq("user_id", customer.id).maybeSingle(),
    ]);
    if (application.error || profile.error) throw application.error || profile.error;
    return json({
      application: application.data ? await riderApplicationData(db, application.data, customer.email) : null,
      approved: profile.data?.approved === true,
    }, 200, { "Cache-Control": "private, no-store" });
  }
  if (req.method !== "POST") return error(405, "Method not allowed.");
  const { body } = await bodyAndFile(req);
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone : "";
  const vehicle = typeof body.vehicle === "string" ? body.vehicle.trim() : "";
  const plate = typeof body.plate_number === "string" ? body.plate_number.trim() : "";
  const serviceArea = typeof body.service_area === "string" ? body.service_area.trim() : "";
  if (fullName.length < 2 || fullName.length > 160 || !/^(09\d{9}|\+639\d{9})$/.test(phone)
    || !vehicle || vehicle.length > 80 || plate.length > 30 || !serviceArea || serviceArea.length > 200) {
    return error(400, "Enter a full name, valid mobile number, vehicle, plate number, and service area.");
  }
  const { error: rpcError } = await db.rpc("medifind_apply_rider_application", {
    p_user_id: customer.id, p_full_name: fullName, p_phone: phone, p_vehicle: vehicle,
    p_plate_number: plate, p_service_area: serviceArea, p_now: new Date().toISOString(),
  });
  if (rpcError) {
    const status = rpcError.code === "40001" ? 409 : rpcError.code === "42501" ? 403 : rpcError.code === "22023" ? 400 : 503;
    return error(status, status === 503 ? "The rider application could not be submitted." : rpcError.message);
  }
  const { data: application, error: applicationError } = await db.from("riders_riderapplication").select("*")
    .eq("user_id", customer.id).single();
  if (applicationError) throw applicationError;
  return json(await riderApplicationData(db, application, customer.email), 201);
}

function riderData(profile: RiderProfile, customer: Customer) {
  return { id: profile.id, email: customer.email, full_name: customer.full_name, phone: customer.phone, vehicle: profile.vehicle, available: profile.available };
}

async function riderMe(db: SupabaseClient, customer: Customer, req: Request) {
  const profile = await riderFor(db, customer);
  if (!isRiderProfile(profile)) return profile;
  if (req.method === "GET") return json(riderData(profile, customer));
  if (req.method !== "PATCH") return error(405, "Method not allowed.");
  const { body } = await bodyAndFile(req);
  if (Object.hasOwn(body, "available")) {
    if (typeof body.available !== "boolean") return error(400, "Availability must be true or false.");
    const { data: updated, error: updateError } = await db.from("riders_riderprofile").update({ available: body.available })
      .eq("id", profile.id).eq("approved", true).select("id,approved,available,vehicle,user_id").maybeSingle();
    if (updateError) throw updateError;
    if (!updated) return error(403, "Rider sign-in failed or this rider account is not approved.");
    return json(riderData(updated as RiderProfile, customer));
  }
  return json(riderData(profile, customer));
}

const statusLabels: Record<string, string> = {
  offered: "Offered", accepted: "Accepted", at_pharmacy: "At pharmacy", picked_up: "Picked up",
  out_for_delivery: "Out for delivery", delivered: "Delivered", unsuccessful: "Unsuccessful",
  returning: "Returning to pharmacy", returned: "Returned", declined: "Declined", cancelled: "Cancelled",
};

async function serializeDelivery(db: SupabaseClient, row: Record<string, unknown>) {
  const [order, events] = await Promise.all([
    db.from("customer_data_customerorder").select("external_id").eq("id", row.order_id).maybeSingle(),
    db.from("riders_deliveryevent").select("status,note,created_at").eq("delivery_id", row.id).order("created_at").order("id"),
  ]);
  if (order.error || events.error) throw order.error || events.error;
  return {
    id: String(row.id), order_reference: order.data?.external_id || "", status: row.status,
    status_label: statusLabels[String(row.status)] || String(row.status), customer_name: row.customer_name,
    customer_phone: row.customer_phone, delivery_address: row.delivery_address, pharmacy_name: row.pharmacy_name,
    pharmacy_address: row.pharmacy_address, payment_method: row.payment_method, amount_due: row.amount_due,
    cash_collected: row.cash_collected, proof_uploaded: Boolean(row.proof), notes: row.notes,
    events: (events.data || []).map((event: Record<string, unknown>) => ({ status: event.status, note: event.note, created_at: event.created_at })),
    created_at: row.created_at, updated_at: row.updated_at,
  };
}

async function riderDeliveries(db: SupabaseClient, customer: Customer, routedUrl: URL) {
  const profile = await riderFor(db, customer);
  if (!isRiderProfile(profile)) return profile;
  const bucket = routedUrl.searchParams.get("bucket");
  let query = db.from("riders_riderdelivery").select("*").eq("rider_id", profile.id).order("created_at", { ascending: false });
  if (bucket === "active") query = query.not("status", "in", "(delivered,returned,declined,cancelled)");
  else if (bucket === "history") query = query.in("status", ["delivered", "unsuccessful", "returning", "returned", "declined", "cancelled"]);
  const { data: rows, error: rowsError } = await query;
  if (rowsError) throw rowsError;
  const result = [];
  for (const row of rows || []) result.push(await serializeDelivery(db, row));
  return json(result, 200, { "Cache-Control": "private, no-store" });
}

type ImageValidation =
  | { ok: false; message: string }
  | { ok: true; extension: string; mime: string };

async function validImage(file: File | null, maxBytes: number): Promise<ImageValidation> {
  if (!file) return { ok: false, message: "An image is required." };
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || "";
  if (!["jpg", "jpeg", "png"].includes(extension) || file.size > maxBytes) return { ok: false, message: "Use a JPG or PNG photo up to 8 MB." };
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => bytes[i] === v);
  if (!jpeg && !png) return { ok: false, message: "The photo contents do not match its file type." };
  return { ok: true, extension: extension === "jpeg" ? "jpg" : extension, mime: jpeg ? "image/jpeg" : "image/png" };
}

function sameCode(left: string, right: string) {
  const a = new TextEncoder().encode(left); const b = new TextEncoder().encode(right);
  if (a.length !== b.length) return false;
  let difference = 0; for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

async function expectedDeliveryCode(deliveryId: string, ownerId: number) {
  const secret = Deno.env.get("MEDIFIND_DJANGO_SIGNING_KEY");
  if (!secret) throw new Error("Delivery-code signing is not configured.");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const message = new TextEncoder().encode(`rider-delivery:${deliveryId}:${ownerId}`);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
  const firstTwelveHex = [...digest.slice(0, 6)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return (Number.parseInt(firstTwelveHex, 16) % 1_000_000).toString().padStart(6, "0");
}

function mutationError(err: { code?: string; message?: string }) {
  const status = err.code === "P0002" ? 404 : err.code === "40001" ? 409 : err.code === "42501" ? 403 : err.code === "22023" ? 400 : 503;
  return error(status, status === 503 ? "The delivery could not be updated." : err.message || "The request could not be completed.");
}

async function riderAction(db: SupabaseClient, customer: Customer, req: Request, deliveryId: string) {
  const profile = await riderFor(db, customer);
  if (!isRiderProfile(profile)) return profile;
  const { body, form } = await bodyAndFile(req);
  const { data: delivery, error: deliveryError } = await db.from("riders_riderdelivery")
    .select("*").eq("id", deliveryId).eq("rider_id", profile.id).maybeSingle();
  if (deliveryError) throw deliveryError;
  if (!delivery) return error(404, "Delivery not found.");
  const target = typeof body.status === "string" ? body.status : "";
  const transitions: Record<string, string[]> = {
    offered: ["accepted", "declined"], accepted: ["at_pharmacy"], at_pharmacy: ["picked_up"],
    picked_up: ["out_for_delivery"], out_for_delivery: ["delivered", "unsuccessful"],
    unsuccessful: ["accepted", "returning"], returning: ["returned"],
  };
  if (!(transitions[String(delivery.status)] || []).includes(target)) return error(400, `Cannot change a ${statusLabels[String(delivery.status)] || delivery.status} delivery to that status.`);
  if (delivery.status === "unsuccessful" && ["accepted", "returning"].includes(target)) return error(403, "Dispatch must approve retries or returns.");
  const note = typeof body.note === "string" ? body.note.slice(0, 500) : "";
  if (target === "unsuccessful" && !note.trim()) return error(400, "Add a brief reason before marking delivery unsuccessful.");
  let verified = false;
  let proofPath: string | null = null;
  let cashCollected = false;
  let uploadedPath: string | null = null;
  if (target === "delivered") {
    if (delivery.confirmation_locked_until && new Date(String(delivery.confirmation_locked_until)).getTime() > Date.now()) {
      return error(429, "Too many incorrect codes. Ask dispatch to unlock delivery confirmation.");
    }
    const code = typeof body.confirmation_code === "string" ? body.confirmation_code : "";
    let expected = "";
    try {
      const { data: order, error: orderError } = await db.from("customer_data_customerorder").select("owner_id").eq("id", delivery.order_id).single();
      if (orderError) throw orderError;
      expected = await expectedDeliveryCode(deliveryId, Number(order.owner_id));
    } catch (e) {
      console.error("MediFind delivery code validation failed", e);
      return error(503, "The delivery confirmation service is temporarily unavailable.");
    }
    if (!/^\d{6}$/.test(code) || !sameCode(code, expected)) {
      const { data: attempt, error: attemptError } = await db.rpc("medifind_record_delivery_code_failure", {
        p_delivery_id: deliveryId, p_rider_id: profile.id, p_now: new Date().toISOString(),
      });
      if (attemptError) return mutationError(attemptError);
      return error(400, "The customer confirmation code is incorrect.");
    }
    const proof = form?.get("proof");
    if (!(proof instanceof File)) return error(400, "Add a proof-of-delivery photo before completing delivery.");
    const validation = await validImage(proof, 8 * 1024 * 1024);
    if (!validation.ok) return error(400, validation.message!);
    cashCollected = !["cod", "cash_on_delivery"].includes(String(delivery.payment_method).toLowerCase())
      || body.cash_collected === true || ["true", "1", "yes"].includes(String(body.cash_collected || "").toLowerCase());
    if (["cod", "cash_on_delivery"].includes(String(delivery.payment_method).toLowerCase()) && !cashCollected) {
      return error(400, "Confirm that the cash due was collected before completing delivery.");
    }
    proofPath = `delivery-proofs/${deliveryId}/${crypto.randomUUID()}.${validation.extension}`;
    const { error: uploadError } = await db.storage.from("medifind-private").upload(proofPath, new Uint8Array(await proof.arrayBuffer()), { contentType: validation.mime!, upsert: false });
    if (uploadError) return error(503, "The proof-of-delivery photo could not be uploaded. Try again.");
    uploadedPath = proofPath;
    verified = true;
  }
  const [auditNote, auditPayload] = await Promise.all([encryptText(""), encryptJson({})]);
  const { error: transitionError } = await db.rpc("medifind_transition_rider_delivery", {
    p_delivery_id: deliveryId, p_rider_id: profile.id, p_actor_id: customer.id, p_status: target, p_note: note,
    p_confirmation_verified: verified, p_proof_path: proofPath, p_cash_collected: cashCollected, p_issue_report: false,
    p_now: new Date().toISOString(), p_audit_note: auditNote, p_audit_payload: auditPayload,
  });
  if (transitionError) {
    if (uploadedPath) await db.storage.from("medifind-private").remove([uploadedPath]);
    return mutationError(transitionError);
  }
  const { data: updated, error: updatedError } = await db.from("riders_riderdelivery").select("*").eq("id", deliveryId).single();
  if (updatedError) throw updatedError;
  return json(await serializeDelivery(db, updated));
}

async function riderIssue(db: SupabaseClient, customer: Customer, req: Request, deliveryId: string) {
  const profile = await riderFor(db, customer);
  if (!isRiderProfile(profile)) return profile;
  const { body, form } = await bodyAndFile(req);
  const reason = typeof body.reason === "string" ? body.reason : "";
  const details = typeof body.details === "string" ? body.details : "";
  if (!["unreachable", "address", "declined", "other"].includes(reason) || !details.trim() || details.length > 1000) return error(400, "Enter a valid delivery issue reason and details.");
  const { data: delivery, error: deliveryError } = await db.from("riders_riderdelivery").select("id,status,rider_id")
    .eq("id", deliveryId).eq("rider_id", profile.id).maybeSingle();
  if (deliveryError) throw deliveryError;
  if (!delivery) return error(404, "Delivery not found.");
  if (!["accepted", "at_pharmacy", "picked_up", "out_for_delivery"].includes(String(delivery.status))) return error(400, "Issues can only be reported on an active delivery.");
  const photo = form?.get("photo");
  let photoPath: string | null = null;
  if (photo instanceof File) {
    const validation = await validImage(photo, 8 * 1024 * 1024);
    if (!validation.ok) return error(400, validation.message!);
    photoPath = `delivery-issues/${deliveryId}/${crypto.randomUUID()}.${validation.extension}`;
    const { error: uploadError } = await db.storage.from("medifind-private").upload(photoPath, new Uint8Array(await photo.arrayBuffer()), { contentType: validation.mime!, upsert: false });
    if (uploadError) return error(503, "The issue photo could not be uploaded. Try again.");
  }
  const [auditNote, auditPayload] = await Promise.all([encryptText(""), encryptJson({})]);
  const { data: result, error: rpcError } = await db.rpc("medifind_report_delivery_issue", {
    p_delivery_id: deliveryId, p_rider_id: profile.id, p_actor_id: customer.id, p_reason: reason,
    p_details: details, p_photo_path: photoPath, p_now: new Date().toISOString(),
    p_audit_note: auditNote, p_audit_payload: auditPayload,
  });
  if (rpcError) {
    if (photoPath) await db.storage.from("medifind-private").remove([photoPath]);
    return mutationError(rpcError);
  }
  const data = result as Record<string, unknown>;
  const issue = data.issue as Record<string, unknown>;
  const { data: updated, error: updatedError } = await db.from("riders_riderdelivery").select("*").eq("id", deliveryId).single();
  if (updatedError) throw updatedError;
  return json({ issue: { id: issue.id, reason: issue.reason, details: issue.details, created_at: issue.created_at }, delivery: await serializeDelivery(db, updated) }, 201);
}

export async function handleRider(db: SupabaseClient, req: Request, route: string, customer: Customer, routedUrl: URL): Promise<Response | null> {
  if (!route.startsWith("/api/rider/")) return null;
  if (!customer.is_active) return error(403, "This account is inactive.");
  try {
    if (route === "/api/rider/application/") return await ownApplication(db, customer, req);
    if (route === "/api/rider/me/") return await riderMe(db, customer, req);
    if (route === "/api/rider/deliveries/" && req.method === "GET") return await riderDeliveries(db, customer, routedUrl);
    const action = route.match(/^\/api\/rider\/deliveries\/([0-9a-f-]{36})\/action\/$/i);
    if (action && req.method === "POST") return await riderAction(db, customer, req, action[1]);
    const issue = route.match(/^\/api\/rider\/deliveries\/([0-9a-f-]{36})\/issues\/$/i);
    if (issue && req.method === "POST") return await riderIssue(db, customer, req, issue[1]);
    return null;
  } catch (e) {
    console.error("MediFind rider route failed", e);
    return error(503, "The rider service is temporarily unavailable.");
  }
}
