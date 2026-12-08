export interface EncryptedBackupEnvelope {
  format: "study-management-encrypted-backup";
  schemaVersion: 1;
  encrypted: true;
  algorithm: "AES-256-GCM";
  kdf: "PBKDF2-SHA256";
  iterations: 310000;
  salt: string;
  iv: string;
  ciphertext: string;
  exportedAt: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt as unknown as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    usage
  );
}

export async function encryptBackupJson(
  payload: unknown,
  password: string
): Promise<EncryptedBackupEnvelope> {
  if (password.length < 8) {
    throw new Error("Backup encryption password must be at least 8 characters.");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const iterations = 310000;
  const key = await deriveAesKey(password, salt, iterations, ["encrypt"]);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    plaintext
  );

  return {
    format: "study-management-encrypted-backup",
    schemaVersion: 1,
    encrypted: true,
    algorithm: "AES-256-GCM",
    kdf: "PBKDF2-SHA256",
    iterations,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encryptedBuf)),
    exportedAt: new Date().toISOString(),
  };
}

export async function decryptBackupEnvelope(
  envelope: EncryptedBackupEnvelope,
  password: string
): Promise<unknown> {
  const salt = fromBase64(envelope.salt);
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  const key = await deriveAesKey(
    password,
    salt,
    envelope.iterations || 310000,
    ["decrypt"]
  );
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    ciphertext as unknown as BufferSource
  );
  return JSON.parse(new TextDecoder().decode(decrypted));
}

export function isEncryptedBackupEnvelope(
  data: unknown
): data is EncryptedBackupEnvelope {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as Record<string, unknown>).format ===
      "study-management-encrypted-backup" &&
    (data as Record<string, unknown>).encrypted === true
  );
}
