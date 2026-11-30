const JSON_PREFIX = "MFDATA1:";
const FILE_PREFIX = "MDFILE1:";

function decodeBase64Url(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)), (char) => char.charCodeAt(0));
}

function encodeBase64Url(value: Uint8Array) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < value.length; i += chunkSize) {
    binary += String.fromCharCode(...value.subarray(i, Math.min(i + chunkSize, value.length)));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function configuredKeys() {
  const values = (Deno.env.get("PRESCRIPTION_ENCRYPTION_KEYS") || "")
    .split(",").map((value) => value.trim()).filter(Boolean);
  if (!values.length) throw new Error("PRESCRIPTION_ENCRYPTION_KEYS is not configured.");
  return values.map((value) => {
    const key = decodeBase64Url(value);
    if (key.length !== 32) throw new Error("An encryption key has an invalid length.");
    return key;
  });
}

async function decryptToken(token: string, keys: Uint8Array[]) {
  const raw = decodeBase64Url(token);
  if (raw.length < 73 || raw[0] !== 0x80 || (raw.length - 57) % 16 !== 0) throw new Error("Encrypted data is malformed.");
  const body = raw.subarray(0, raw.length - 32);
  const signature = raw.subarray(raw.length - 32);
  const iv = raw.subarray(9, 25);
  const ciphertext = raw.subarray(25, raw.length - 32);
  for (const key of keys) {
    const signingKey = await crypto.subtle.importKey("raw", key.subarray(0, 16), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify("HMAC", signingKey, signature, body)) continue;
    const encryptionKey = await crypto.subtle.importKey("raw", key.subarray(16), { name: "AES-CBC" }, false, ["decrypt"]);
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CBC", iv }, encryptionKey, ciphertext));
  }
  throw new Error("Encrypted data could not be authenticated.");
}

async function encryptToken(plaintext: Uint8Array) {
  const key = configuredKeys()[0];
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const timestamp = BigInt(Math.floor(Date.now() / 1000));
  const stamp = new Uint8Array(8);
  for (let i = 7; i >= 0; i--) stamp[7 - i] = Number((timestamp >> BigInt(i * 8)) & 0xffn);
  const encryptionKey = await crypto.subtle.importKey("raw", key.subarray(16), { name: "AES-CBC" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv }, encryptionKey, plaintext));
  const body = new Uint8Array(1 + stamp.length + iv.length + ciphertext.length);
  body[0] = 0x80;
  body.set(stamp, 1);
  body.set(iv, 9);
  body.set(ciphertext, 25);
  const signingKey = await crypto.subtle.importKey("raw", key.subarray(0, 16), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", signingKey, body));
  const token = new Uint8Array(body.length + signature.length);
  token.set(body);
  token.set(signature, body.length);
  return encodeBase64Url(token);
}

export async function decryptJson(value: unknown) {
  if (typeof value !== "string" || !value.startsWith(JSON_PREFIX)) {
    if (typeof value === "string") {
      try { return JSON.parse(value); } catch { return value; }
    }
    return value;
  }
  const plaintext = await decryptToken(value.slice(JSON_PREFIX.length), configuredKeys());
  return JSON.parse(new TextDecoder().decode(plaintext));
}

export async function encryptJson(value: unknown) {
  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  return `${JSON_PREFIX}${await encryptToken(plaintext)}`;
}

export async function decryptText(value: unknown) {
  if (typeof value !== "string" || !value.startsWith(JSON_PREFIX)) return typeof value === "string" ? value : "";
  const plaintext = await decryptToken(value.slice(JSON_PREFIX.length), configuredKeys());
  return new TextDecoder().decode(plaintext);
}

export async function encryptText(value: string) {
  return `${JSON_PREFIX}${await encryptToken(new TextEncoder().encode(value))}`;
}

export async function encryptFile(value: Uint8Array) {
  return new TextEncoder().encode(`${FILE_PREFIX}${await encryptToken(value)}`);
}

export async function decryptFile(value: Uint8Array) {
  const prefix = new TextEncoder().encode(FILE_PREFIX);
  if (value.length < prefix.length || !prefix.every((byte, index) => value[index] === byte)) return value;
  return await decryptToken(new TextDecoder().decode(value.subarray(prefix.length)), configuredKeys());
}
