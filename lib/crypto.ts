import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const PREFIX = "enc:v1:";
const ALGORITHM = "aes-256-gcm";

function getEncryptionKey(): Buffer | null {
  const raw = process.env.TOKEN_ENCRYPTION_KEY || process.env.AUTH_SECRET;
  if (!raw) return null;
  return createHash("sha256").update(raw).digest();
}

/**
 * Encrypts a sensitive token using AES-256-GCM.
 * Returns the original value if no encryption key is configured (e.g. minimal local dev),
 * or a prefixed `enc:v1:<iv>:<authTag>:<ciphertext>` string.
 */
export function encryptToken(plaintext: string | null | undefined): string | undefined {
  if (!plaintext) return undefined;
  if (plaintext.startsWith(PREFIX)) return plaintext;

  const key = getEncryptionKey();
  if (!key) return plaintext;

  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts a token encrypted by `encryptToken`.
 * Backward-compatible: if the value does not have the `enc:v1:` prefix, returns it as-is.
 */
export function decryptToken(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith(PREFIX)) return value;

  const key = getEncryptionKey();
  if (!key) {
    throw new Error("TOKEN_ENCRYPTION_KEY or AUTH_SECRET is required to decrypt stored tokens.");
  }

  const parts = value.slice(PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted token format.");
  }

  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const encrypted = Buffer.from(dataB64, "base64");

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}
