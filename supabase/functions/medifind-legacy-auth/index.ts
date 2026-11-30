import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};
type Customer = {
  id: number; email: string; full_name: string; first_name: string; last_name: string;
  phone: string; is_staff: boolean; is_active: boolean;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function setup() {
  const url = Deno.env.get("SUPABASE_URL");
  const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
  const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
  const adminKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publishableKey = publishableKeys.default || Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !adminKey || !publishableKey) throw new Error("Supabase function keys are unavailable.");
  const options = { auth: { autoRefreshToken: false, persistSession: false } };
  return {
    url,
    admin: createClient(url, adminKey, options),
    auth: createClient(url, publishableKey, options),
  };
}

function base64Bytes(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function equalBytes(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

async function verifiesDjangoPassword(encoded: string, password: string) {
  const [algorithm, iterationsText, salt, digest] = encoded.split("$");
  const iterations = Number(iterationsText);
  if (algorithm !== "pbkdf2_sha256" || !Number.isInteger(iterations) || iterations < 1 || iterations > 2_000_000 || !salt || !digest) return false;
  try {
    const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const derived = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations, hash: "SHA-256" },
      material,
      256,
    );
    return equalBytes(new Uint8Array(derived), base64Bytes(digest));
  } catch {
    return false;
  }
}

async function profileFor(user: User, admin: SupabaseClient): Promise<Customer> {
  const { data: link, error: linkError } = await admin.from("app_user_identity")
    .select("customer_id").eq("auth_user_id", user.id).maybeSingle();
  if (linkError) throw new Error(linkError.message);
  let customer: Customer | null = null;
  if (link?.customer_id !== null && link?.customer_id !== undefined) {
    const { data, error } = await admin.from("accounts_customer")
      .select("id,email,full_name,first_name,last_name,phone,is_staff,is_active")
      .eq("id", link.customer_id).single();
    if (error) throw new Error(error.message);
    customer = data as Customer;
  } else {
    const email = (user.email || "").trim().toLowerCase();
    if (!email) throw new Error("The account has no email address.");
    const { data, error } = await admin.from("accounts_customer")
      .select("id,email,full_name,first_name,last_name,phone,is_staff,is_active")
      .eq("email", email).maybeSingle();
    if (error) throw new Error(error.message);
    customer = data as Customer | null;
    if (!customer) {
      const metadata = user.user_metadata || {};
      const firstName = typeof metadata.first_name === "string" ? metadata.first_name.trim() : "";
      const lastName = typeof metadata.last_name === "string" ? metadata.last_name.trim() : "";
      const fullName = [firstName, lastName].filter(Boolean).join(" ")
        || (typeof metadata.full_name === "string" ? metadata.full_name.trim() : "")
        || email.split("@")[0];
      const phone = typeof metadata.phone === "string" ? metadata.phone.trim() : "";
      const { data: created, error: createError } = await admin.from("accounts_customer").insert({
        password: "!", last_login: null, is_superuser: false, email,
        first_name: firstName, last_name: lastName, is_staff: false, is_active: true,
        date_joined: new Date().toISOString(), full_name: fullName.slice(0, 120), phone: phone.slice(0, 24),
      }).select("id,email,full_name,first_name,last_name,phone,is_staff,is_active").single();
      if (createError) throw new Error(createError.message);
      customer = created as Customer;
    }
    if (!customer.is_active) throw new Error("This account is inactive.");
    const { error: attachError } = await admin.from("app_user_identity")
      .insert({ auth_user_id: user.id, customer_id: customer.id });
    if (attachError) {
      const { data: raced, error: racedError } = await admin.from("app_user_identity")
        .select("customer_id").eq("auth_user_id", user.id).maybeSingle();
      if (racedError || raced?.customer_id !== customer.id) throw new Error(attachError.message);
    }
  }
  if (!customer || !customer.is_active) throw new Error("This account is inactive.");
  return customer;
}

async function serialize(customer: Customer, admin: SupabaseClient) {
  const { data: member, error: memberError } = await admin.from("pharmacies_pharmacymember")
    .select("pharmacy_id").eq("user_id", customer.id).eq("active", true).maybeSingle();
  if (memberError) throw new Error(memberError.message);
  let pharmacyStatus: string | null = null;
  if (member) {
    const { data: pharmacy, error } = await admin.from("administration_pharmacyapplication")
      .select("status").eq("id", member.pharmacy_id).maybeSingle();
    if (error) throw new Error(error.message);
    if (pharmacy && pharmacy.status !== "Archived") pharmacyStatus = pharmacy.status;
  }
  const { data: rider, error: riderError } = await admin.from("riders_riderprofile")
    .select("approved").eq("user_id", customer.id).maybeSingle();
  if (riderError) throw new Error(riderError.message);
  return {
    id: customer.id, email: customer.email, full_name: customer.full_name,
    first_name: customer.first_name, last_name: customer.last_name, phone: customer.phone,
    is_staff: customer.is_staff, pharmacy_status: pharmacyStatus, is_rider: rider?.approved === true,
  };
}

async function issueSession(auth: SupabaseClient, admin: SupabaseClient, email: string, password: string) {
  const result = await auth.auth.signInWithPassword({ email, password });
  if (result.error || !result.data.session || !result.data.user) return null;
  const customer = await profileFor(result.data.user, admin);
  return {
    customer: await serialize(customer, admin),
    access: result.data.session.access_token,
    refresh: result.data.session.refresh_token,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ detail: "Method not allowed." }, 405);
  let payload: Record<string, unknown>;
  try { payload = await req.json(); } catch { return json({ detail: "Enter a valid email and password." }, 400); }
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length > 256) {
    return json({ detail: "Enter a valid email and password." }, 400);
  }

  try {
    const { auth, admin } = setup();
    if (payload.action === "register") {
      const firstName = typeof payload.first_name === "string" ? payload.first_name.trim() : "";
      const lastName = typeof payload.last_name === "string" ? payload.last_name.trim() : "";
      const phone = typeof payload.phone === "string" ? payload.phone.trim() : "";
      if (!firstName || !lastName || firstName.length + lastName.length + 1 > 120) {
        return json({ detail: "Enter a first and last name with 120 characters or fewer." }, 400);
      }
      if (!/^(?:09|\+639)\d{9}$/.test(phone.replace(/[\s().-]/g, ""))) {
        return json({ detail: "Enter a valid Philippine mobile number." }, 400);
      }
      if (password.length < 8) return json({ detail: "Use at least 8 characters for your password." }, 400);

      const { data: legacy, error: legacyError } = await admin.from("accounts_customer")
        .select("id").eq("email", email).maybeSingle();
      if (legacyError) throw new Error(legacyError.message);
      if (legacy) return json({ detail: "An account already uses this email. Sign in instead." }, 409);

      const created = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { first_name: firstName, last_name: lastName, full_name: `${firstName} ${lastName}`, phone },
      });
      if (created.error) {
        return json({ detail: "An account could not be created with this email. Sign in or use another email." }, 409);
      }
      const session = await issueSession(auth, admin, email, password);
      return session ? json(session, 201) : json({ detail: "Could not finish creating the account. Try signing in." }, 503);
    }

    try {
      const session = await issueSession(auth, admin, email, password);
      if (session) return json(session);
    } catch (error) {
      console.error("MediFind account linking failed", error);
      return json({ detail: "Could not load this account. Please try again." }, 503);
    }

    // Existing Supabase accounts must authenticate through Supabase Auth only.
    // The PBKDF2 fallback is used only to migrate an unlinked Django account.
    const { data: legacy, error: legacyError } = await admin.from("accounts_customer")
      .select("id,email,password,first_name,last_name,full_name,phone,is_staff,is_active")
      .eq("email", email).maybeSingle();
    if (legacyError) throw new Error(legacyError.message);
    if (!legacy || !legacy.is_active) return json({ detail: "Email or password is incorrect." }, 401);
    const linked = await admin.from("app_user_identity").select("auth_user_id")
      .eq("customer_id", legacy.id).maybeSingle();
    if (linked.error) throw new Error(linked.error.message);
    if (linked.data) return json({ detail: "Email or password is incorrect." }, 401);

    const rate = await admin.rpc("consume_legacy_auth_attempt", {
      p_customer_id: legacy.id, p_max_attempts: 10, p_window_seconds: 900,
    });
    if (rate.error) throw new Error(rate.error.message);
    if (rate.data !== true) return json({ detail: "Too many sign-in attempts. Try again in 15 minutes." }, 429);
    if (!await verifiesDjangoPassword(legacy.password, password)) {
      return json({ detail: "Email or password is incorrect." }, 401);
    }

    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        first_name: legacy.first_name,
        last_name: legacy.last_name,
        full_name: legacy.full_name,
        phone: legacy.phone,
      },
    });
    if (created.error) {
      // A concurrent first login may have created the account. Sign in once more
      // and let the identity bridge's unique constraints arbitrate the link.
      const racedSession = await issueSession(auth, admin, email, password);
      if (racedSession) return json(racedSession);
      console.error("Supabase Auth account creation failed", { status: created.error.status, code: created.error.code });
      return json({ detail: "Could not sign in to this account. Please try again." }, 503);
    }
    const migrated = await issueSession(auth, admin, email, password);
    if (!migrated) return json({ detail: "Could not finish signing in. Please try again." }, 503);
    return json(migrated);
  } catch (error) {
    console.error("MediFind sign-in failed", error);
    return json({ detail: "The account service is temporarily unavailable." }, 503);
  }
});
