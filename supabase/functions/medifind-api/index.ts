import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type User } from "npm:@supabase/supabase-js@2";
import { decryptFile, decryptJson, decryptText, encryptFile, encryptJson, encryptText } from "./fernet.ts";
import { handleAdministration } from "./admin.ts";
import { handlePharmacy } from "./pharmacy.ts";
import { handleRider } from "./rider.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, PATCH, POST, DELETE, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

type Customer = {
  id: number;
  email: string;
  full_name: string;
  first_name: string;
  last_name: string;
  phone: string;
  is_staff: boolean;
  is_active: boolean;
  profile_photo?: string | null;
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      ...headers,
    },
  });
}

function clients() {
  const url = Deno.env.get("SUPABASE_URL");
  const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
  const key = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase function secrets are unavailable.");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function authenticatedUser(req: Request): Promise<User | null> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await clients().auth.getUser(token);
  if (error) return null;
  return data.user;
}

function isValidPhone(value: string) {
  return /^(?:09|\+639)\d{9}$/.test(value.replace(/[\s().-]/g, ""));
}

async function publicMedicineId(medicine: {
  name: string; generic: string; strength: string; form: string; unit: string; prescription: boolean;
}) {
  const parts = [medicine.name, medicine.generic, medicine.strength, medicine.form, medicine.unit]
    .map((value) => value.trim().toLowerCase());
  parts.push(medicine.prescription ? "True" : "False");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.join("|")));
  const hex = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  return `catalog-${hex.slice(0, 32)}`;
}

async function customerCatalog(customer: Customer) {
  const db = clients();
  const { data: pharmacies, error: pharmaciesError } = await db.from("administration_pharmacyapplication")
    .select("id,name,address,phone,contact_numbers,hours,is_open,accepts_orders,latitude,longitude,location_verified")
    .eq("status", "Approved").order("id");
  if (pharmaciesError) throw new Error(pharmaciesError.message);
  const pharmacyIds = (pharmacies || []).map((row) => row.id);
  const pharmacyData = new Map((pharmacies || []).map((row) => [row.id, {
    id: row.id, name: row.name, address: row.address, phone: row.phone,
    contactNumbers: Array.isArray(row.contact_numbers) && row.contact_numbers.length ? row.contact_numbers : row.phone ? [row.phone] : [],
    hours: row.hours || "Confirm hours with the pharmacy", live: true, isOpen: row.is_open,
    acceptsOrders: row.accepts_orders,
    point: row.location_verified && row.latitude !== null && row.longitude !== null
      ? { lat: Number(row.latitude), lon: Number(row.longitude) } : null,
  }]));
  if (!pharmacyIds.length) return { medicines: [], pharmacies: [], offers: [] };

  const [medicineResult, prescriptionResult] = await Promise.all([
    db.from("administration_medicinerequest")
      .select("id,name,generic,strength,form,unit,prescription,pharmacy_id")
      .eq("status", "Approved").in("pharmacy_id", pharmacyIds).order("id"),
    db.from("customer_data_customerprescription")
      .select("id,external_id,data").eq("owner_id", customer.id),
  ]);
  if (medicineResult.error || prescriptionResult.error) throw new Error(medicineResult.error?.message || prescriptionResult.error?.message);
  const medicineRows = (medicineResult.data || []).filter((row) => row.generic && row.strength && row.form);
  const medicineIds = medicineRows.map((row) => row.id);
  if (!medicineIds.length) return { medicines: [], pharmacies: [...pharmacyData.values()], offers: [] };
  const inventoryResult = await db.from("pharmacies_inventory")
    .select("medicine_id,price,stock,reserved,available").in("medicine_id", medicineIds).order("medicine_id");
  if (inventoryResult.error) throw new Error(inventoryResult.error.message);
  const inventory = new Map((inventoryResult.data || []).map((row) => [row.medicine_id, row]));

  const owned = prescriptionResult.data || [];
  const currentPrescriptionIds: number[] = [];
  const prescriptionById = new Map<number, { externalId: string; revision: number; status: string }>();
  for (const row of owned) {
    const data = await decryptJson(row.data) as Record<string, unknown>;
    const revision = Number(data.revision);
    if (Number.isInteger(revision) && (data.status === "approved" || data.status === "partially_approved")) {
      currentPrescriptionIds.push(Number(row.id));
      prescriptionById.set(Number(row.id), { externalId: row.external_id, revision, status: String(data.status) });
    }
  }
  const approved = new Set<string>();
  if (currentPrescriptionIds.length) {
    const reviews = await db.from("pharmacies_prescriptionreview")
      .select("prescription_id,pharmacy_id,revision,status,approved")
      .in("prescription_id", currentPrescriptionIds)
      .in("status", ["approved", "partially_approved"]);
    if (reviews.error) throw new Error(reviews.error.message);
    for (const review of reviews.data || []) {
      const prescription = prescriptionById.get(Number(review.prescription_id));
      if (!prescription || review.revision !== prescription.revision || review.status !== prescription.status) continue;
      const lines = await decryptJson(review.approved) as unknown;
      if (!Array.isArray(lines)) continue;
      for (const line of lines) {
        if (line && typeof line === "object" && typeof line.medicineId === "string") {
          approved.add(`${line.medicineId}|${review.pharmacy_id}`);
        }
      }
    }
  }

  const medicines = new Map<string, Record<string, unknown>>();
  const offers: { medicineId: string; pharmacyId: string; price: number; stock: number }[] = [];
  for (const medicine of medicineRows) {
    const stock = inventory.get(medicine.id);
    if (!stock) continue;
    const id = await publicMedicineId(medicine);
    medicines.set(id, {
      id, name: medicine.name, generic: medicine.generic, strength: medicine.strength,
      form: medicine.form, unit: medicine.unit, prescription: medicine.prescription,
      category: "Pharmacy catalog", description: "Confirm suitability and directions with your pharmacist.", live: true,
    });
    if (!pharmacyData.has(medicine.pharmacy_id)) continue;
    if (medicine.prescription && !approved.has(`${id}|${medicine.pharmacy_id}`)) continue;
    offers.push({ medicineId: id, pharmacyId: medicine.pharmacy_id, price: Number(stock.price), stock: stock.available ? Number(stock.stock) - Number(stock.reserved) : 0 });
  }
  return { medicines: [...medicines.values()], pharmacies: [...pharmacyData.values()], offers };
}

function validFile(file: File, allowed: Record<string, { mime: string; signature: number[] }>) {
  const extension = file.name.toLowerCase().split(".").pop() || "";
  const rule = allowed[extension];
  return rule ? { extension, rule } : null;
}

async function prescriptionResponse(row: Record<string, unknown>, supabaseUrl: string) {
  const id = Number(row.id);
  const path = typeof row.file === "string" && row.file ? `/api/customer/prescriptions/${id}/file/` : null;
  return {
    id,
    external_id: row.external_id,
    data: await decryptJson(row.data),
    original_filename: path ? await decryptText(row.original_filename) : "",
    file_url: path ? `${supabaseUrl}${path}` : null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function prescriptionFile(req: Request, customer: Customer, id: number) {
  if (req.method !== "GET") return json({ detail: "Method not allowed." }, 405);
  const db = clients();
  const { data: record, error } = await db.from("customer_data_customerprescription")
    .select("file,original_filename")
    .eq("id", id)
    .eq("owner_id", customer.id)
    .maybeSingle();
  if (error) {
    console.error("MediFind prescription file lookup failed", error);
    return json({ detail: "Could not load this file." }, 500);
  }
  if (!record || !record.file) return json({ detail: "No file is attached." }, 404);
  const downloaded = await db.storage.from("medifind-private").download(record.file);
  if (downloaded.error || !downloaded.data) return json({ detail: "The file is unavailable." }, 404);
  let plaintext: Uint8Array;
  let filename: string;
  try {
    plaintext = await decryptFile(new Uint8Array(await downloaded.data.arrayBuffer()));
    filename = await decryptText(record.original_filename);
  } catch (error) {
    console.error("MediFind prescription decryption failed", error);
    return json({ detail: "Private file encryption is not configured correctly." }, 503);
  }
  const safeName = (filename || "prescription").replace(/[\r\n"\\/]/g, "_").slice(0, 180);
  const contentType = safeName.toLowerCase().endsWith(".pdf") ? "application/pdf"
    : safeName.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
  return new Response(plaintext, {
    status: 200,
    headers: {
      ...corsHeaders,
      "Cache-Control": "private, no-store",
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    },
  });
}

async function prescriptions(req: Request, customer: Customer, route: string) {
  const db = clients();
  if (route === "/api/customer/prescriptions/") {
    if (req.method === "GET") {
      const { data, error } = await db.from("customer_data_customerprescription")
        .select("id,external_id,data,file,original_filename,created_at,updated_at")
        .eq("owner_id", customer.id)
        .order("created_at", { ascending: false });
      if (error) {
        console.error("MediFind prescription read failed", error);
        return json({ detail: "Could not load prescriptions." }, 500);
      }
      try {
        const url = Deno.env.get("SUPABASE_URL") || "";
        const output = await Promise.all((data || []).map((row) => prescriptionResponse(row, url)));
        return json(output, 200, { "Cache-Control": "private, no-store" });
      } catch (error) {
        console.error("MediFind prescription decryption failed", error);
        return json({ detail: "Private file encryption is not configured correctly." }, 503);
      }
    }
    if (req.method !== "POST") return json({ detail: "Method not allowed." }, 405);
    let form: FormData;
    try { form = await req.formData(); } catch { return json({ detail: "Expected a prescription form." }, 400); }
    const externalId = String(form.get("external_id") || "").trim();
    if (!externalId || externalId.length > 80) return json({ external_id: "This field is required." }, 400);
    let rawData: unknown;
    try {
      const value = form.get("data");
      rawData = typeof value === "string" ? JSON.parse(value) : value;
    } catch { return json({ data: "Expected a JSON object." }, 400); }
    if (!rawData || typeof rawData !== "object" || Array.isArray(rawData)) return json({ data: "Expected a JSON object." }, 400);
    const data = rawData as Record<string, unknown>;
    const supplied = form.get("file");
    const upload = supplied instanceof File && supplied.size ? supplied : null;
    if (upload) {
      const valid = validFile(upload, {
        jpg: { mime: "image/jpeg", signature: [0xff, 0xd8, 0xff] },
        jpeg: { mime: "image/jpeg", signature: [0xff, 0xd8, 0xff] },
        png: { mime: "image/png", signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
        pdf: { mime: "application/pdf", signature: [0x25, 0x50, 0x44, 0x46, 0x2d] },
      });
      if (upload.size > 10 * 1024 * 1024) return json({ file: "Files must be 10 MB or smaller." }, 400);
      if (!valid) return json({ file: "Use a JPG, PNG, or PDF file." }, 400);
      const header = new Uint8Array(await upload.slice(0, 8).arrayBuffer());
      if (!valid.rule.signature.every((byte, index) => header[index] === byte)) return json({ file: "The file contents do not match its extension." }, 400);
    }

    const existingResult = await db.from("customer_data_customerprescription")
      .select("id,external_id,data,file,original_filename,created_at,updated_at")
      .eq("owner_id", customer.id)
      .eq("external_id", externalId)
      .maybeSingle();
    if (existingResult.error) {
      console.error("MediFind prescription lookup failed", existingResult.error);
      return json({ detail: "Could not save this prescription." }, 500);
    }
    const existing = existingResult.data;
    let currentData: Record<string, unknown> = {};
    if (existing) {
      try { currentData = await decryptJson(existing.data) as Record<string, unknown>; }
      catch (error) {
        console.error("MediFind prescription decryption failed", error);
        return json({ detail: "Private file encryption is not configured correctly." }, 503);
      }
    }
    const reviewResult = existing
      ? await db.from("pharmacies_prescriptionreview").select("id,pharmacy_id,revision,status,version").eq("prescription_id", existing.id).maybeSingle()
      : { data: null, error: null };
    if (reviewResult.error) {
      console.error("MediFind prescription review lookup failed", reviewResult.error);
      return json({ detail: "Could not save this prescription." }, 500);
    }
    const review = reviewResult.data;
    const pharmacyId = typeof data.pharmacyId === "string" ? data.pharmacyId : "";
    const state = data.status;
    const revision = Number(data.revision ?? 1);
    if (!Number.isInteger(revision) || revision < 1 || revision > 1_000_000) return json({ detail: "Revision must be a positive whole number." }, 400);

    if (review && !pharmacyId) return json({ detail: "Retain the assigned pharmacy to continue this review." }, 400);
    if (!review && !pharmacyId) {
      if (state !== "draft") return json({ detail: "Choose an approved pharmacy for prescription review." }, 400);
      if (!upload && !existing?.file) return json({ detail: "Attach a prescription file." }, 400);
      const cleanData = { ...data, revision, managed: false, approved: [], note: "" };
      return await savePrescriptionRow(db, customer, externalId, existing, cleanData, upload);
    }

    const pharmacyResult = await db.from("administration_pharmacyapplication")
      .select("id,is_open,status").eq("id", pharmacyId).eq("status", "Approved").maybeSingle();
    if (pharmacyResult.error) {
      console.error("MediFind prescription pharmacy lookup failed", pharmacyResult.error);
      return json({ detail: "Could not save this prescription." }, 500);
    }
    const pharmacy = pharmacyResult.data;
    if (!pharmacy) return json({ detail: "Choose an approved pharmacy for prescription review." }, 400);
    if (review && review.pharmacy_id !== pharmacy.id && (review.status !== "draft" || revision !== 1)) {
      return json({ detail: "Submit a separate prescription to change pharmacies." }, 400);
    }
    if (review && revision < review.revision) return json({ detail: "Refresh this prescription before editing it." }, 409);
    if (review && revision === review.revision && review.status !== "draft") {
      if (upload && existing?.file) return json({ detail: "Replace the prescription to change its file." }, 400);
      return json(await prescriptionResponse(existing, Deno.env.get("SUPABASE_URL") || ""));
    }
    if (review && revision !== review.revision && revision !== review.revision + 1) return json({ detail: "The next file revision must follow the current revision." }, 400);
    if (review && revision > review.revision && !upload) return json({ detail: "Attach a replacement file for the new revision." }, 400);
    if (state !== "draft" && state !== "pending") return json({ detail: "Only the assigned pharmacist can set a prescription decision." }, 400);
    if (!upload && !existing?.file) return json({ detail: "Attach a prescription file before submitting." }, 400);
    const normalized = { ...data, pharmacyId: pharmacy.id, revision, managed: true, approved: [], note: "" };
    if (state === "pending") {
      if (!pharmacy.is_open) return json({ detail: "Choose an open pharmacy." }, 400);
      const requested = data.requested ?? [];
      if (!Array.isArray(requested) || requested.length > 100 || requested.some((line) => !line || typeof line !== "object" || Array.isArray(line))) {
        return json({ detail: "Use a valid list of requested medicines." }, 400);
      }
      const medicineResult = await db.from("administration_medicinerequest")
        .select("name,generic,strength,form,unit,prescription")
        .eq("status", "Approved")
        .eq("prescription", true);
      if (medicineResult.error) {
        console.error("MediFind prescription catalog validation failed", medicineResult.error);
        return json({ detail: "Could not validate requested medicines." }, 500);
      }
      const known = new Set(await Promise.all((medicineResult.data || []).map((medicine) => publicMedicineId(medicine))));
      const seen = new Set<string>();
      for (const line of requested as Record<string, unknown>[]) {
        const medicineId = line.medicineId;
        const quantity = line.quantity;
        if (typeof medicineId !== "string" || seen.has(medicineId) || !known.has(medicineId)
          || typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
          return json({ detail: "Choose distinct prescription medicines from the catalog." }, 400);
        }
        seen.add(medicineId);
      }
    }
    return await savePrescriptionRow(db, customer, externalId, existing, normalized, upload, { pharmacy, review, state });
  }

  const fileMatch = route.match(/^\/api\/customer\/prescriptions\/(\d+)\/file\/$/);
  if (fileMatch) {
    const id = Number(fileMatch[1]);
    if (!Number.isSafeInteger(id) || id < 1) return json({ detail: "Not found." }, 404);
    return await prescriptionFile(req, customer, id);
  }
  return json({ detail: "Method not allowed." }, 405);
}

async function savePrescriptionRow(
  db: ReturnType<typeof clients>,
  customer: Customer,
  externalId: string,
  existing: Record<string, unknown> | null,
  data: Record<string, unknown>,
  upload: File | null,
  reviewContext?: { pharmacy: { id: string }; review: { id: number; revision: number; version: number } | null; state: unknown },
) {
  const now = new Date().toISOString();
  let storagePath = typeof existing?.file === "string" ? existing.file : "";
  let oldStoragePath = "";
  if (upload) {
    const extension = upload.name.toLowerCase().split(".").pop() || "bin";
    storagePath = `customer-prescriptions/${customer.id}/${crypto.randomUUID()}.${extension}`;
    let encrypted: Uint8Array;
    try { encrypted = await encryptFile(new Uint8Array(await upload.arrayBuffer())); }
    catch (error) {
      console.error("MediFind prescription encryption failed", error);
      return json({ detail: "Private file encryption is not configured correctly." }, 503);
    }
    const stored = await db.storage.from("medifind-private").upload(storagePath, encrypted, {
      contentType: "application/octet-stream",
      upsert: false,
    });
    if (stored.error) {
      console.error("MediFind prescription upload failed", stored.error);
      return json({ detail: "Could not upload this prescription file." }, 500);
    }
    oldStoragePath = typeof existing?.file === "string" ? existing.file : "";
  }

  let protectedData: string;
  let protectedName: string;
  try {
    protectedData = await encryptJson(data);
    protectedName = upload
      ? await encryptText(upload.name.split(/[\\/]/).pop()?.slice(0, 255) || "prescription")
      : typeof existing?.original_filename === "string" ? existing.original_filename : await encryptText("");
  } catch (error) {
    if (upload && storagePath) await db.storage.from("medifind-private").remove([storagePath]);
    console.error("MediFind prescription encryption failed", error);
    return json({ detail: "Private file encryption is not configured correctly." }, 503);
  }
  const values = {
    external_id: externalId,
    data: protectedData,
    file: storagePath || null,
    original_filename: protectedName,
    owner_id: customer.id,
    ...(existing ? {} : { created_at: now }),
    updated_at: now,
  };
  const saved = existing
    ? await db.from("customer_data_customerprescription").update(values).eq("id", existing.id).eq("owner_id", customer.id)
      .select("id,external_id,data,file,original_filename,created_at,updated_at").single()
    : await db.from("customer_data_customerprescription").insert(values)
      .select("id,external_id,data,file,original_filename,created_at,updated_at").single();
  if (saved.error) {
    if (upload && storagePath) await db.storage.from("medifind-private").remove([storagePath]);
    console.error("MediFind prescription save failed", saved.error);
    return json({ detail: "Could not save this prescription." }, 500);
  }

  if (reviewContext) {
    const review = reviewContext.review;
    const reviewValues = {
      prescription_id: saved.data.id,
      pharmacy_id: reviewContext.pharmacy.id,
      revision: Number(data.revision),
      status: reviewContext.state,
      approved: await encryptJson([]),
      note: await encryptText(""),
      reviewer_id: null,
      reviewed_at: null,
      version: review ? review.version + 1 : 1,
    };
    const savedReview = review
      ? await db.from("pharmacies_prescriptionreview").update(reviewValues).eq("id", review.id)
      : await db.from("pharmacies_prescriptionreview").insert(reviewValues);
    if (savedReview.error) {
      console.error("MediFind prescription review save failed", savedReview.error);
      return json({ detail: "Could not submit this prescription for review." }, 500);
    }

    const action = review ? "Prescription replaced" : "Prescription submitted";
    await db.from("pharmacies_pharmacyaudit").insert({
      pharmacy_id: reviewContext.pharmacy.id,
      actor_id: customer.id,
      action,
      target: externalId,
      note: await encryptText(""),
      payload: await encryptJson({}),
      created_at: now,
    });
    if (reviewContext.state === "pending") {
      const marker = `${data.revision}:${data.updatedAt || Date.now()}`;
      const eventKey = `prescription:${externalId}:pending:${marker}`;
      await db.from("customer_data_customernotification").upsert({
        owner_id: customer.id, kind: "prescription", reference: externalId,
        status: "pending", event_key: eventKey, created_at: now,
      }, { onConflict: "owner_id,event_key", ignoreDuplicates: true });
    }
  }

  if (oldStoragePath && oldStoragePath !== storagePath) {
    const { error } = await db.storage.from("medifind-private").remove([oldStoragePath]);
    if (error) console.error("MediFind old prescription cleanup failed", error);
  }
  return json(await prescriptionResponse(saved.data, Deno.env.get("SUPABASE_URL") || ""), existing ? 200 : 201, { "Cache-Control": "private, no-store" });
}

async function customerFor(user: User): Promise<Customer> {
  const db = clients();
  const { data: link, error: linkError } = await db
    .from("app_user_identity")
    .select("customer_id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (linkError) throw new Error(linkError.message);
  if (link?.customer_id !== null && link?.customer_id !== undefined) {
    const { data, error } = await db.from("accounts_customer")
      .select("id,email,full_name,first_name,last_name,phone,is_staff,is_active,profile_photo")
      .eq("id", link.customer_id)
      .single();
    if (error) throw new Error(error.message);
    if (!data.is_active) throw new Error("This account is inactive.");
    return data as Customer;
  }

  const email = (user.email || "").trim().toLowerCase();
  if (!email) throw new Error("The signed-in account has no email address.");
  let { data: customer, error } = await db.from("accounts_customer")
    .select("id,email,full_name,first_name,last_name,phone,is_staff,is_active,profile_photo")
    .eq("email", email)
    .maybeSingle();
  if (error) throw new Error(error.message);

  if (!customer) {
    const metadata = user.user_metadata || {};
    const firstName = typeof metadata.first_name === "string" ? metadata.first_name.trim() : "";
    const lastName = typeof metadata.last_name === "string" ? metadata.last_name.trim() : "";
    const fallbackName = typeof metadata.full_name === "string" ? metadata.full_name.trim() : "";
    const fullName = [firstName, lastName].filter(Boolean).join(" ") || fallbackName || email.split("@")[0];
    const phone = typeof metadata.phone === "string" ? metadata.phone.trim() : "";
    const { data: created, error: createError } = await db.from("accounts_customer")
      .insert({
        password: "!",
        last_login: null,
        is_superuser: false,
        email,
        first_name: firstName,
        last_name: lastName,
        is_staff: false,
        is_active: true,
        date_joined: new Date().toISOString(),
        full_name: fullName.slice(0, 120),
        phone: phone.slice(0, 24),
      })
      .select("id,email,full_name,first_name,last_name,phone,is_staff,is_active,profile_photo")
      .single();
    if (createError) throw new Error(createError.message);
    customer = created;
  }

  if (!customer.is_active) throw new Error("This account is inactive.");
  const { error: attachError } = await db.from("app_user_identity")
    .insert({ auth_user_id: user.id, customer_id: customer.id });
  if (attachError) {
    // Another request may have linked this Auth user while this request was
    // looking up the legacy account. Re-read only that identity before failing.
    const { data: racedLink, error: racedError } = await db.from("app_user_identity")
      .select("customer_id")
      .eq("auth_user_id", user.id)
      .maybeSingle();
    if (racedError || racedLink?.customer_id !== customer.id) throw new Error(attachError.message);
  }
  return customer as Customer;
}

async function serializeCustomer(customer: Customer) {
  const db = clients();
  let profilePhotoUrl: string | null = null;
  if (customer.profile_photo) {
    const { data, error } = await db.storage.from("medifind-private").createSignedUrl(customer.profile_photo, 86400);
    if (!error) profilePhotoUrl = data.signedUrl;
    else console.error("MediFind profile photo URL could not be created", error);
  }
  let pharmacyStatus: string | null = null;
  const { data: membership, error: memberError } = await db.from("pharmacies_pharmacymember")
    .select("pharmacy_id")
    .eq("user_id", customer.id)
    .eq("active", true)
    .maybeSingle();
  if (memberError) throw new Error(memberError.message);
  if (membership) {
    const { data: pharmacy, error } = await db.from("administration_pharmacyapplication")
      .select("status")
      .eq("id", membership.pharmacy_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (pharmacy && pharmacy.status !== "Archived") pharmacyStatus = pharmacy.status;
  }
  const { data: rider, error: riderError } = await db.from("riders_riderprofile")
    .select("approved")
    .eq("user_id", customer.id)
    .maybeSingle();
  if (riderError) throw new Error(riderError.message);
  return {
    id: customer.id,
    email: customer.email,
    full_name: customer.full_name,
    first_name: customer.first_name,
    last_name: customer.last_name,
    phone: customer.phone,
    profile_photo_url: profilePhotoUrl,
    is_staff: customer.is_staff,
    pharmacy_status: pharmacyStatus,
    is_rider: rider?.approved === true,
  };
}

async function me(req: Request, method: string) {
  const user = await authenticatedUser(req);
  if (!user) return json({ detail: "Authentication credentials were not provided or are invalid." }, 401);
  let customer: Customer;
  try {
    customer = await customerFor(user);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load this account.";
    const status = message === "This account is inactive." ? 403 : 500;
    console.error("MediFind identity lookup failed", error);
    return json({ detail: status === 403 ? message : "Could not load this account." }, status);
  }

  if (method === "GET") {
    return json(await serializeCustomer(customer), 200, { "Cache-Control": "private, no-store" });
  }
  if (method !== "PATCH") return json({ detail: "Method not allowed." }, 405);

  let payload: Record<string, unknown>;
  try { payload = await req.json(); } catch { return json({ detail: "Expected a JSON object." }, 400); }
  const firstName = typeof payload.first_name === "string" ? payload.first_name.trim() : customer.first_name;
  const lastName = typeof payload.last_name === "string" ? payload.last_name.trim() : customer.last_name;
  const phone = typeof payload.phone === "string" ? payload.phone.trim() : customer.phone;
  if (!firstName || !lastName) return json({ detail: "Enter your first and last name." }, 400);
  if (firstName.length + lastName.length + 1 > 120) return json({ detail: "Use 120 characters or fewer for your full name." }, 400);
  if (phone && !isValidPhone(phone)) return json({ detail: "Enter a valid Philippine mobile number." }, 400);

  const { data: updated, error } = await clients().from("accounts_customer")
    .update({ first_name: firstName, last_name: lastName, full_name: `${firstName} ${lastName}`, phone })
    .eq("id", customer.id)
    .select("id,email,full_name,first_name,last_name,phone,is_staff,is_active,profile_photo")
    .single();
  if (error) {
    console.error("MediFind profile update failed", error);
    return json({ detail: "Could not update the account. Please try again." }, 500);
  }
  return json(await serializeCustomer(updated as Customer), 200, { "Cache-Control": "private, no-store" });
}

async function profilePhoto(req: Request) {
  const user = await authenticatedUser(req);
  if (!user) return json({ detail: "Authentication credentials were not provided or are invalid." }, 401);
  if (req.method !== "POST") return json({ detail: "Method not allowed." }, 405);
  let customer: Customer;
  try { customer = await customerFor(user); }
  catch { return json({ detail: "Could not load this account." }, 503); }
  let form: FormData;
  try { form = await req.formData(); }
  catch { return json({ detail: "Choose a profile photo." }, 400); }
  const file = form.get("file");
  if (!(file instanceof File)) return json({ detail: "Choose a profile photo." }, 400);
  if (!file.size || file.size > 5 * 1024 * 1024) return json({ detail: "Profile photos must be up to 5 MB." }, 400);
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || "";
  const bytes = new Uint8Array(await file.arrayBuffer());
  const jpeg = [0xff, 0xd8, 0xff].every((value, index) => bytes[index] === value);
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => bytes[index] === value);
  if (!((jpeg && ["jpg", "jpeg"].includes(extension)) || (png && extension === "png"))) {
    return json({ detail: "Choose a valid JPG or PNG photo." }, 400);
  }
  const db = clients();
  const path = `profile-photos/${customer.id}/${crypto.randomUUID()}.${jpeg ? "jpg" : "png"}`;
  const { error: uploadError } = await db.storage.from("medifind-private").upload(path, bytes, {
    contentType: jpeg ? "image/jpeg" : "image/png", upsert: false,
  });
  if (uploadError) return json({ detail: "The profile photo could not be uploaded. Try again." }, 503);
  const { data: updated, error: updateError } = await db.from("accounts_customer").update({ profile_photo: path })
    .eq("id", customer.id).select("id,email,full_name,first_name,last_name,phone,is_staff,is_active,profile_photo").single();
  if (updateError) {
    await db.storage.from("medifind-private").remove([path]);
    console.error("MediFind profile photo update failed", updateError);
    return json({ detail: "The profile photo could not be saved. Try again." }, 503);
  }
  if (customer.profile_photo) await db.storage.from("medifind-private").remove([customer.profile_photo]);
  return json(await serializeCustomer(updated as Customer), 200, { "Cache-Control": "private, no-store" });
}

const orderMessages: Record<string, string> = {
  awaiting_confirmation: "Your order was sent to the pharmacy for confirmation.",
  confirmed: "The pharmacy confirmed your order.", preparing: "The pharmacy is preparing your order.",
  ready_for_pickup: "Your pickup order is ready.", ready_for_collection: "Your order is ready for rider pickup.",
  collected: "Your pickup order was collected.", cancelled: "Your order was cancelled.",
  rejected: "The pharmacy could not accept your order.", rider_collected: "The rider picked up your order.",
  out_for_delivery: "Your order is out for delivery.", delivered: "Your order was delivered.",
  delivery_issue: "Delivery could not be completed. The pharmacy will follow up.",
  delivery_retry: "A delivery retry has been approved.", returning: "Your order is being returned to the pharmacy.",
  returned: "Your order was returned to the pharmacy.",
};
const prescriptionMessages: Record<string, string> = {
  pending: "Your prescription was sent to the pharmacy for review.",
  approved: "The pharmacist approved your prescription request.",
  partially_approved: "The pharmacist partially approved your prescription request.",
  rejected: "The pharmacist could not approve your prescription request.",
  needs_clearer_photo: "The pharmacist needs a clearer prescription image.",
};

async function notifications(req: Request, customer: Customer, route: string) {
  const db = clients();
  if (route === "/api/customer/notifications/" && req.method === "GET") {
    const { data, error } = await db.from("customer_data_customernotification")
      .select("id,kind,reference,status,created_at,read_at")
      .eq("owner_id", customer.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(100);
    if (error) {
      console.error("MediFind notification read failed", error);
      return json({ detail: "Could not load notifications." }, 500);
    }
    return json((data || []).map((row) => ({
      ...row,
      title: `${row.kind === "order" ? "Order" : "Prescription"} update`,
      message: (row.kind === "order" ? orderMessages : prescriptionMessages)[row.status]
        || `Your ${row.kind} status changed.`,
    })), 200, { "Cache-Control": "private, no-store" });
  }
  if (route === "/api/customer/notifications/read-all/" && req.method === "POST") {
    const { error } = await db.from("customer_data_customernotification")
      .update({ read_at: new Date().toISOString() })
      .eq("owner_id", customer.id)
      .is("read_at", null);
    if (error) {
      console.error("MediFind notification update failed", error);
      return json({ detail: "Could not update notifications." }, 500);
    }
    return json(null, 204, { "Cache-Control": "private, no-store" });
  }
  const match = route.match(/^\/api\/customer\/notifications\/(\d+)\/read\/$/);
  if (match && req.method === "POST") {
    const id = Number(match[1]);
    const existing = await db.from("customer_data_customernotification")
      .select("id,kind,reference,status,created_at,read_at")
      .eq("id", id)
      .eq("owner_id", customer.id)
      .maybeSingle();
    if (existing.error) {
      console.error("MediFind notification read failed", existing.error);
      return json({ detail: "Could not load notification." }, 500);
    }
    if (!existing.data) return json({ detail: "Not found." }, 404);
    let row = existing.data;
    if (!row.read_at) {
      const updated = await db.from("customer_data_customernotification")
        .update({ read_at: new Date().toISOString() })
        .eq("id", id)
        .eq("owner_id", customer.id)
        .select("id,kind,reference,status,created_at,read_at")
        .single();
      if (updated.error) {
        console.error("MediFind notification update failed", updated.error);
        return json({ detail: "Could not update notification." }, 500);
      }
      row = updated.data;
    }
    const messages = row.kind === "order" ? orderMessages : prescriptionMessages;
    return json({
      ...row,
      title: `${row.kind === "order" ? "Order" : "Prescription"} update`,
      message: messages[row.status] || `Your ${row.kind} status changed.`,
    }, 200, { "Cache-Control": "private, no-store" });
  }
  return json({ detail: "Method not allowed." }, 405);
}

function normalizedOrderIntent(data: Record<string, unknown>) {
  const pharmacy = data.pharmacy as Record<string, unknown>;
  const recipient = data.recipient as Record<string, unknown>;
  const address = data.address && typeof data.address === "object" ? data.address as Record<string, unknown> : {};
  const lines = data.lines as Record<string, unknown>[];
  return {
    pharmacy: String(pharmacy.id),
    method: String(data.method),
    recipient: { name: String(recipient.name || "").trim(), phone: String(recipient.phone || "").trim() },
    address: data.method === "delivery" ? {
      street: String(address.street || "").trim(), barangay: String(address.barangay || "").trim(),
      city: String(address.city || "").trim(), province: String(address.province || "").trim(),
      postalCode: String(address.postalCode || "").trim(),
    } : null,
    lines: lines.map((line) => {
      const medicine = line.medicine as Record<string, unknown>;
      const approval = line.approval && typeof line.approval === "object" ? line.approval as Record<string, unknown> : null;
      return {
        medicine: String(medicine.id), quantity: line.quantity,
        approval: approval ? { prescriptionId: approval.prescriptionId ?? null, revision: approval.revision ?? null } : null,
      };
    }).sort((left, right) => left.medicine.localeCompare(right.medicine)),
  };
}

async function saveOrder(req: Request, customer: Customer) {
  let payload: Record<string, unknown>;
  try { payload = await req.json(); } catch { return json({ detail: "Expected order details." }, 400); }
  const externalId = typeof payload.external_id === "string" ? payload.external_id.trim() : "";
  const data = payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)
    ? payload.data as Record<string, unknown> : null;
  if (!externalId || externalId.length > 80 || !data || data.id !== externalId) return json({ detail: "Complete order details are required." }, 400);
  const db = clients();
  if (data.status === "cancelled") {
    const { data: result, error } = await db.rpc("cancel_customer_order", {
      p_customer_id: customer.id, p_external_id: externalId, p_now_ms: Date.now(),
      p_audit_note: "", p_audit_payload: "{}",
    });
    if (error) return orderRpcError(error);
    return json(result.order, 200, { "Cache-Control": "private, no-store" });
  }

  const pharmacyData = data.pharmacy && typeof data.pharmacy === "object" && !Array.isArray(data.pharmacy)
    ? data.pharmacy as Record<string, unknown> : null;
  const pharmacyId = typeof pharmacyData?.id === "string" ? pharmacyData.id : "";
  const lines = Array.isArray(data.lines) ? data.lines as Record<string, unknown>[] : [];
  const recipient = data.recipient && typeof data.recipient === "object" && !Array.isArray(data.recipient)
    ? data.recipient as Record<string, unknown> : null;
  if (!pharmacyId || !recipient || !lines.length || lines.length > 100 || lines.some((line) => !line || typeof line !== "object" || Array.isArray(line))) {
    return json({ detail: "Choose a pharmacy and between 1 and 100 medicine lines." }, 400);
  }
  const submitted = data as Record<string, unknown>;
  const intent = normalizedOrderIntent(submitted);
  const pharmacyResult = await db.from("administration_pharmacyapplication")
    .select("id").eq("id", pharmacyId).eq("status", "Approved").maybeSingle();
  if (pharmacyResult.error) return json({ detail: "Could not validate the selected pharmacy." }, 500);
  if (!pharmacyResult.data) return json({ detail: "Choose an approved pharmacy." }, 400);

  const medicineResult = await db.from("administration_medicinerequest")
    .select("id,name,generic,strength,form,unit,prescription,pharmacy_id")
    .eq("pharmacy_id", pharmacyId).eq("status", "Approved");
  if (medicineResult.error) return json({ detail: "Could not validate the medicine catalog." }, 500);
  const medicineByPublicId = new Map<string, Record<string, unknown>>();
  for (const medicine of medicineResult.data || []) {
    if (!medicine.generic || !medicine.strength || !medicine.form) continue;
    medicineByPublicId.set(await publicMedicineId(medicine), medicine);
  }
  const uniqueIds = new Set<string>();
  const lineSpecs: { input: Record<string, unknown>; publicId: string; medicineId: string; approval: Record<string, unknown> | null }[] = [];
  for (const input of lines) {
    const medicine = input.medicine && typeof input.medicine === "object" && !Array.isArray(input.medicine)
      ? input.medicine as Record<string, unknown> : null;
    const publicId = typeof medicine?.id === "string" ? medicine.id : "";
    const found = medicineByPublicId.get(publicId);
    const quantity = input.quantity;
    if (!found || typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 100 || uniqueIds.has(publicId)) {
      return json({ detail: "A medicine is unavailable or its quantity is invalid." }, 400);
    }
    uniqueIds.add(publicId);
    lineSpecs.push({ input, publicId, medicineId: String(found.id), approval: input.approval && typeof input.approval === "object" ? input.approval as Record<string, unknown> : null });
  }

  const approvedLineByKey = new Map<string, { reviewId: number; revision: number; quantity: number }>();
  const rxLineSpecs = lineSpecs.filter((line) => Boolean(medicineByPublicId.get(line.publicId)?.prescription) || !!line.approval);
  if (rxLineSpecs.length) {
    const prescriptions = await db.from("customer_data_customerprescription")
      .select("id,external_id,data").eq("owner_id", customer.id);
    if (prescriptions.error) return json({ detail: "Could not validate prescription approvals." }, 500);
    const prescriptionByExternal = new Map<string, { id: number; revision: number; status: string }>();
    try {
      for (const row of prescriptions.data || []) {
        const rxData = await decryptJson(row.data) as Record<string, unknown>;
        prescriptionByExternal.set(row.external_id, { id: Number(row.id), revision: Number(rxData.revision), status: String(rxData.status) });
      }
    } catch (error) {
      console.error("MediFind prescription approval check could not decrypt records", error);
      return json({ detail: "Prescription approval service is not configured." }, 503);
    }
    const reviewIds = [...prescriptionByExternal.values()].map((row) => row.id);
    if (reviewIds.length) {
      const reviews = await db.from("pharmacies_prescriptionreview")
        .select("id,prescription_id,pharmacy_id,revision,status,approved")
        .eq("pharmacy_id", pharmacyId).in("prescription_id", reviewIds)
        .in("status", ["approved", "partially_approved"]);
      if (reviews.error) return json({ detail: "Could not validate prescription approvals." }, 500);
      for (const line of rxLineSpecs) {
        const approval = line.approval;
        const prescription = typeof approval?.prescriptionId === "string" ? prescriptionByExternal.get(approval.prescriptionId) : null;
        const review = (reviews.data || []).find((row) => prescription && Number(row.prescription_id) === prescription.id
          && Number(row.revision) === prescription.revision && Number(approval?.revision) === Number(row.revision)
          && (prescription.status === "approved" || prescription.status === "partially_approved") && row.status === prescription.status);
        if (!review) return json({ detail: "This prescription approval is missing or outdated." }, 400);
        let approvedLines: unknown;
        try { approvedLines = await decryptJson(review.approved); }
        catch (error) {
          console.error("MediFind pharmacist approval could not be decrypted", error);
          return json({ detail: "Prescription approval service is not configured." }, 503);
        }
        const grant = Array.isArray(approvedLines) ? approvedLines.find((item) => item && typeof item === "object" && item.medicineId === line.publicId) as Record<string, unknown> | undefined : undefined;
        if (!grant || !Number.isInteger(grant.quantity) || Number(grant.quantity) < 1) return json({ detail: "Pharmacist approval is required for this medicine." }, 400);
        approvedLineByKey.set(line.publicId, { reviewId: Number(review.id), revision: Number(review.revision), quantity: Number(grant.quantity) });
      }
    }
    if (approvedLineByKey.size !== rxLineSpecs.length) return json({ detail: "Pharmacist approval is required for this medicine." }, 400);
  }

  const rpcLines = lineSpecs.map((line) => {
    const grant = approvedLineByKey.get(line.publicId);
    return {
      medicine_id: line.medicineId, public_id: line.publicId, quantity: line.input.quantity,
      ...(grant ? { review_id: grant.reviewId, revision: grant.revision, approved_quantity: grant.quantity } : {}),
    };
  });
  const { data: result, error } = await db.rpc("place_customer_order", {
    p_customer_id: customer.id,
    p_external_id: externalId,
    p_submission_key: String(data.submissionKey || ""),
    p_intent: intent,
    p_method: String(data.method || ""),
    p_pharmacy_id: pharmacyId,
    p_recipient: data.recipient || {},
    p_address: data.address || null,
    p_lines: rpcLines,
    p_now_ms: Date.now(),
    p_audit_note: "",
    p_audit_payload: "{}",
  });
  if (error) return orderRpcError(error);
  return json(result.order, result.created ? 201 : 200, { "Cache-Control": "private, no-store" });
}

function orderRpcError(error: { code?: string; message?: string }) {
  const code = error.code || "";
  const status = code === "P0002" ? 404 : code === "42501" ? 403 : code === "40001" ? 409 : code === "22023" ? 400 : 500;
  const detail = status < 500 && error.message ? error.message : "Could not save this order. Please refresh and try again.";
  if (status === 500) console.error("MediFind order transaction failed", { code });
  return json({ detail }, status);
}

async function orders(req: Request, customer: Customer) {
  if (req.method === "POST") return await saveOrder(req, customer);
  if (req.method !== "GET") return json({ detail: "Method not allowed." }, 405);
  const db = clients();
  const { data: rows, error } = await db.from("customer_data_customerorder")
    .select("id,external_id,data,created_at,updated_at")
    .eq("owner_id", customer.id)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("MediFind order read failed", error);
    return json({ detail: "Could not load orders." }, 500);
  }
  if (!rows?.length) return json([], 200, { "Cache-Control": "private, no-store" });

  const orderIds = rows.map((row) => row.id);
  const [managedResult, deliveryResult] = await Promise.all([
    db.from("pharmacies_pharmacyorder").select("order_id").in("order_id", orderIds),
    db.from("riders_riderdelivery").select("id,order_id,status,created_at").in("order_id", orderIds).order("created_at", { ascending: false }),
  ]);
  if (managedResult.error || deliveryResult.error) {
    console.error("MediFind order metadata read failed", managedResult.error || deliveryResult.error);
    return json({ detail: "Could not load orders." }, 500);
  }
  const managed = new Set((managedResult.data || []).map((row) => row.order_id));
  const visible = rows.filter((row) => !(row.external_id.startsWith("DEMO-") && !managed.has(row.id)));
  const deliveryRows = (deliveryResult.data || []).filter((row) => !["offered", "declined", "cancelled"].includes(row.status));
  const deliveryIds = deliveryRows.map((row) => row.id);
  const eventResult = deliveryIds.length
    ? await db.from("riders_deliveryevent").select("delivery_id,status,created_at").in("delivery_id", deliveryIds).order("created_at")
    : { data: [], error: null };
  if (eventResult.error) {
    console.error("MediFind delivery events read failed", eventResult.error);
    return json({ detail: "Could not load orders." }, 500);
  }
  const aliases: Record<string, string> = {
    accepted: "confirmed", at_pharmacy: "preparing", picked_up: "preparing",
    out_for_delivery: "out_for_delivery", delivered: "delivered", unsuccessful: "delivery_failed",
    returning: "delivery_failed", returned: "delivery_failed",
  };
  const notes: Record<string, string> = {
    accepted: "A rider accepted the assignment.", at_pharmacy: "The rider arrived at the pharmacy.",
    picked_up: "The sealed order was picked up.", out_for_delivery: "The order is out for delivery.",
    delivered: "The rider marked the order delivered.",
    unsuccessful: "Delivery could not be completed. Dispatch will follow up.",
    returning: "The order is being returned to the pharmacy.", returned: "The order was returned to the pharmacy.",
  };
  const eventsByDelivery = new Map<string, { status: string; at: number; note: string }[]>();
  for (const event of eventResult.data || []) {
    const list = eventsByDelivery.get(event.delivery_id) || [];
    list.push({ status: aliases[event.status] || event.status, at: Date.parse(event.created_at), note: notes[event.status] || "Delivery status updated." });
    eventsByDelivery.set(event.delivery_id, list);
  }
  const deliveriesByOrder = new Map<number, typeof deliveryRows>();
  for (const delivery of deliveryRows) {
    const list = deliveriesByOrder.get(delivery.order_id) || [];
    list.push(delivery);
    deliveriesByOrder.set(delivery.order_id, list);
  }
  const responseRows = visible.map((row) => {
    const data = row.data && typeof row.data === "object" && !Array.isArray(row.data) ? { ...row.data } : row.data;
    if (!data || typeof data !== "object" || data.managed) return row;
    const delivery = (deliveriesByOrder.get(row.id) || [])[0];
    if (!delivery) return row;
    return {
      ...row,
      data: {
        ...data,
        status: aliases[delivery.status] || data.status,
        events: [...(Array.isArray(data.events) ? data.events : []), ...(eventsByDelivery.get(delivery.id) || [])],
      },
    };
  });
  return json(responseRows, 200, { "Cache-Control": "private, no-store" });
}

async function customerDeliveryCode(customer: Customer, externalId: string) {
  const db = clients();
  const { data: order, error: orderError } = await db.from("customer_data_customerorder")
    .select("id")
    .eq("external_id", externalId)
    .eq("owner_id", customer.id)
    .maybeSingle();
  if (orderError) {
    console.error("MediFind delivery-code order lookup failed", orderError);
    return json({ detail: "Could not load this order." }, 500);
  }
  if (!order) return json({ detail: "Order not found." }, 404);

  const { data: delivery, error: deliveryError } = await db.from("riders_riderdelivery")
    .select("id,status")
    .eq("order_id", order.id)
    .eq("status", "out_for_delivery")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (deliveryError) {
    console.error("MediFind delivery-code lookup failed", deliveryError);
    return json({ detail: "Could not load this delivery." }, 500);
  }
  if (!delivery) return json({ detail: "No active delivery is out for delivery." }, 409);

  const signingKey = Deno.env.get("MEDIFIND_DJANGO_SIGNING_KEY");
  if (!signingKey) return json({ detail: "The delivery code service is not configured." }, 503);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(signingKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const message = new TextEncoder().encode(`rider-delivery:${delivery.id}:${customer.id}`);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
  const firstTwelveHex = [...digest.slice(0, 6)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const code = (Number.parseInt(firstTwelveHex, 16) % 1_000_000).toString().padStart(6, "0");
  return json({ code, delivery_status: delivery.status }, 200, { "Cache-Control": "private, no-store" });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(req.url);
  const requestedPath = url.searchParams.get("path") || "/";
  const routedUrl = new URL(requestedPath, "https://medifind.invalid");
  if (routedUrl.origin !== "https://medifind.invalid") return json({ detail: "Invalid API path." }, 400);
  const route = routedUrl.pathname;
  if (route === "/api/auth/me/photo/") return await profilePhoto(req);
  if (route === "/api/auth/me/" || route === "/api/auth/me") return await me(req, req.method);
  const user = await authenticatedUser(req);
  if (!user) return json({ detail: "Authentication credentials were not provided or are invalid." }, 401);
  let customer: Customer;
  try { customer = await customerFor(user); }
  catch (error) {
    const message = error instanceof Error ? error.message : "Could not load this account.";
    console.error("MediFind identity lookup failed", error);
    return json({ detail: message === "This account is inactive." ? message : "Could not load this account." }, message === "This account is inactive." ? 403 : 500);
  }
  const administrationResponse = await handleAdministration(clients(), req, route, customer);
  if (administrationResponse) return administrationResponse;
  const pharmacyResponse = await handlePharmacy(clients(), req, route, customer, routedUrl);
  if (pharmacyResponse) return pharmacyResponse;
  const riderResponse = await handleRider(clients(), req, route, customer, routedUrl);
  if (riderResponse) return riderResponse;
  if (route === "/api/customer/notifications/" || route === "/api/customer/notifications/read-all/" || /^\/api\/customer\/notifications\/\d+\/read\/$/.test(route)) {
    return await notifications(req, customer, route);
  }
  if (route === "/api/customer/catalog/") {
    if (req.method !== "GET") return json({ detail: "Method not allowed." }, 405);
    try { return json(await customerCatalog(customer), 200, { "Cache-Control": "private, no-store" }); }
    catch (error) {
      console.error("MediFind customer catalog failed", error);
      return json({ detail: "The personalized medicine catalog is temporarily unavailable." }, 503);
    }
  }
  if (route === "/api/customer/prescriptions/" || /^\/api\/customer\/prescriptions\/\d+\/file\/$/.test(route)) {
    return await prescriptions(req, customer, route);
  }
  if (route === "/api/customer/orders/") return await orders(req, customer);
  const deliveryCodeMatch = route.match(/^\/api\/customer\/orders\/([^/]+)\/delivery-code\/$/);
  if (deliveryCodeMatch && req.method === "GET") {
    let externalId = "";
    try { externalId = decodeURIComponent(deliveryCodeMatch[1]); }
    catch { return json({ detail: "Invalid order reference." }, 400); }
    return await customerDeliveryCode(customer, externalId);
  }
  return json({ detail: "This MediFind API route has not been migrated yet." }, 501);
});
