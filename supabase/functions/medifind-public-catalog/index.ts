import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function response(body: unknown, status = 200, cache = "no-store") {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Cache-Control": cache,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
  const key = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase function secrets are unavailable.");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function allRows<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

async function catalogData() {
  const db = adminClient();
  const pharmacies = await allRows((from, to) => db
    .from("administration_pharmacyapplication")
    .select("id,name,address,phone,contact_numbers,hours,is_open,accepts_orders,latitude,longitude,location_verified")
    .eq("status", "Approved")
    .order("id")
    .range(from, to));

  const pharmacyById = new Map(pharmacies.map((pharmacy) => [pharmacy.id, {
    id: pharmacy.id,
    name: pharmacy.name,
    address: pharmacy.address,
    phone: pharmacy.phone,
    contactNumbers: Array.isArray(pharmacy.contact_numbers) && pharmacy.contact_numbers.length
      ? pharmacy.contact_numbers
      : pharmacy.phone ? [pharmacy.phone] : [],
    hours: pharmacy.hours || "Confirm hours with the pharmacy",
    live: true,
    isOpen: pharmacy.is_open,
    acceptsOrders: pharmacy.accepts_orders,
    point: pharmacy.location_verified && pharmacy.latitude !== null && pharmacy.longitude !== null
      ? { lat: Number(pharmacy.latitude), lon: Number(pharmacy.longitude) }
      : null,
  }]));

  const pharmacyIds = pharmacies.map((pharmacy) => pharmacy.id);
  if (!pharmacyIds.length) return { medicines: [], pharmacies: [], offers: [] };

  const medicines = await allRows((from, to) => db
    .from("administration_medicinerequest")
    .select("id,name,generic,strength,form,unit,prescription,description,pharmacy_id")
    .eq("status", "Approved")
    .in("pharmacy_id", pharmacyIds)
    .order("id")
    .range(from, to));
  const publishableMedicines = medicines.filter((medicine) => medicine.generic && medicine.strength && medicine.form);
  const medicineIds = publishableMedicines.map((medicine) => medicine.id);
  if (!medicineIds.length) return { medicines: [], pharmacies: [...pharmacyById.values()], offers: [] };

  const inventory = await allRows((from, to) => db
    .from("pharmacies_inventory")
    .select("medicine_id,price,stock,reserved,available")
    .in("medicine_id", medicineIds)
    .order("medicine_id")
    .range(from, to));
  const inventoryByMedicine = new Map(inventory.map((row) => [row.medicine_id, row]));
  const medicinesByPublicId = new Map<string, Record<string, unknown>>();
  const offers: { medicineId: string; pharmacyId: string; price: number; stock: number }[] = [];

  for (const medicine of publishableMedicines) {
    const row = inventoryByMedicine.get(medicine.id);
    if (!row) continue;
    const publicId = await publicMedicineId(medicine);
    medicinesByPublicId.set(publicId, {
      id: publicId,
      name: medicine.name,
      generic: medicine.generic,
      strength: medicine.strength,
      form: medicine.form,
      unit: medicine.unit,
      prescription: medicine.prescription,
      category: "Pharmacy catalog",
      description: "Confirm suitability and directions with your pharmacist.",
      live: true,
    });
    const pharmacyId = medicine.pharmacy_id;
    if (!pharmacyById.has(pharmacyId)) continue;
    // Prescription stock is only returned by the authenticated customer catalog
    // after pharmacist approval. This endpoint deliberately exposes public data.
    if (medicine.prescription) continue;
    offers.push({
      medicineId: publicId,
      pharmacyId,
      price: Number(row.price),
      stock: row.available ? Number(row.stock) - Number(row.reserved) : 0,
    });
  }

  return {
    medicines: [...medicinesByPublicId.values()],
    pharmacies: [...pharmacyById.values()],
    offers,
  };
}

async function publicMedicineId(medicine: {
  name: string; generic: string; strength: string; form: string; unit: string; prescription: boolean;
}) {
  const parts = [medicine.name, medicine.generic, medicine.strength, medicine.form, medicine.unit]
    .map((value) => value.trim().toLowerCase());
  // Match Django's string representation of bool so IDs stay stable across
  // the backend transition (Python serializes these as True/False).
  parts.push(medicine.prescription ? "True" : "False");
  const bytes = new TextEncoder().encode(parts.join("|"));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  return `catalog-${hex.slice(0, 32)}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return response({ detail: "Method not allowed." }, 405);
  try {
    const data = await catalogData();
    return response(data, 200, "public, max-age=15, stale-while-revalidate=30");
  } catch (error) {
    console.error("Public catalog query failed", error);
    return response({ detail: "The medicine catalog is temporarily unavailable." }, 503);
  }
});
