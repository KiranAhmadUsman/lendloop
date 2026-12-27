/**
 * HMAC-SHA256 signatures for traffic between Convex and n8n. Both sides share
 * a secret; a message whose signature does not match is refused.
 */
const encoder = new TextEncoder();

/** How old a signed message may be, which limits replaying a copied one. */
export const MAX_AGE_MS = 5 * 60 * 1000;

function importKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function sign(secret: string, message: string) {
  const signature = await crypto.subtle.sign(
    "HMAC",
    await importKey(secret),
    encoder.encode(message),
  );
  return Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** `subtle.verify` compares in constant time, so timing leaks nothing. */
export async function verify(
  secret: string,
  message: string,
  signature: string,
) {
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(signature.slice(i * 2, i * 2 + 2), 16);
  }
  return await crypto.subtle.verify(
    "HMAC",
    await importKey(secret),
    bytes,
    encoder.encode(message),
  );
}

export function isFresh(timestamp: string, now: number) {
  const sentAt = /^\d{13}$/.test(timestamp) ? Number(timestamp) : NaN;
  return Math.abs(now - sentAt) <= MAX_AGE_MS;
}
