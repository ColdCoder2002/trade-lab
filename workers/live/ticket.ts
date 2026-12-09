// Relay ticket: AES-256-GCM, made by our API (backend/services/relay.py), opened here.
// Layout: base64url(nonce[12] + ciphertext + tag), associated data "tl-relay-v1".

export type Creds = {
  /** user id */ u: number;
  /** Angel client code */ c: string;
  /** the user's own SmartAPI key */ k: string;
  /** Angel JWT (no "Bearer ") */ j: string;
  /** Angel feed token */ f: string;
  /** ticket valid until, unix seconds */ e: number;
};

const AAD = new TextEncoder().encode("tl-relay-v1");

function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const std = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob(std);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function importKey(b64: string): Promise<CryptoKey> {
  const raw = fromB64(b64);
  if (raw.length !== 32) throw new Error("RELAY_KEY must be 32 bytes");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
}

/** The ticket's credentials, or null if it is forged, broken or expired. */
export async function openTicket(ticket: string, key: CryptoKey, nowS = Date.now() / 1000): Promise<Creds | null> {
  try {
    const blob = fromB64(ticket);
    if (blob.length < 12 + 16) return null;
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: blob.slice(0, 12), additionalData: AAD },
      key,
      blob.slice(12),
    );
    const c = JSON.parse(new TextDecoder().decode(plain)) as Creds;
    if (typeof c.u !== "number" || !c.c || !c.k || !c.j || !c.f || typeof c.e !== "number") return null;
    return c.e > nowS ? c : null;
  } catch {
    return null;
  }
}

/** The browser sends ["tl.v1", ticket] as WebSocket sub-protocols: never in the URL. */
export function ticketFromProtocols(header: string | null): string | null {
  const parts = (header ?? "").split(",").map((p) => p.trim());
  return parts[0] === PROTOCOL && parts[1] ? parts[1] : null;
}

export const PROTOCOL = "tl.v1";
