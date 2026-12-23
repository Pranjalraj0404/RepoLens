import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { encryptToken, decryptToken } from "@/lib/crypto";

describe("Token Encryption", () => {
  const originalSecret = process.env.TOKEN_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.TOKEN_ENCRYPTION_KEY = "test-secret-key-for-aes-256-gcm";
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.TOKEN_ENCRYPTION_KEY;
    } else {
      process.env.TOKEN_ENCRYPTION_KEY = originalSecret;
    }
  });

  it("encrypts and decrypts a token round-trip", () => {
    const raw = "gho_1234567890abcdef";
    const encrypted = encryptToken(raw);
    expect(encrypted).toBeDefined();
    expect(encrypted).not.toBe(raw);
    expect(encrypted!.startsWith("enc:v1:")).toBe(true);
    expect(decryptToken(encrypted)).toBe(raw);
  });

  it("is backward-compatible with plaintext tokens", () => {
    expect(decryptToken("gho_plaintext")).toBe("gho_plaintext");
    expect(decryptToken(null)).toBeNull();
  });
});
