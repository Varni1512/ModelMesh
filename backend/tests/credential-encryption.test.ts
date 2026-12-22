import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CredentialEncryptionError,
  CredentialEncryptionService,
} from "../src/modules/crypto/credential-encryption.service.js";

describe("CredentialEncryptionService (AES-256-GCM)", () => {
  const keyV1 = randomBytes(32).toString("hex");
  const keyV0 = randomBytes(32).toString("hex");
  const wrongKey = randomBytes(32).toString("hex");

  it("encrypts and decrypts credentials using unique random IVs per operation", () => {
    const service = new CredentialEncryptionService({
      currentVersion: "v1",
      masterKey: keyV1,
    });

    const enc1 = service.encrypt("gsk_secret_provider_key_123");
    const enc2 = service.encrypt("gsk_secret_provider_key_123");

    expect(enc1.version).toBe("v1");
    expect(enc1.payload).not.toBe(enc2.payload); // unique IVs
    expect(enc1.payload).not.toContain("gsk_secret_provider_key_123");

    expect(service.decrypt(enc1.payload)).toBe("gsk_secret_provider_key_123");
    expect(service.decrypt(enc2.payload)).toBe("gsk_secret_provider_key_123");
  });

  it("rejects tampered ciphertext, tampered auth tag, and wrong decryption keys", () => {
    const service = new CredentialEncryptionService({
      currentVersion: "v1",
      masterKey: keyV1,
    });
    const encrypted = service.encrypt("sk-openai-secret");
    const parsed = JSON.parse(encrypted.payload) as {
      v: string;
      iv: string;
      tag: string;
      ct: string;
    };

    // Tamper auth tag
    const badTag = Buffer.from(parsed.tag, "base64");
    badTag[0] ^= 0xff;
    expect(() =>
      service.decrypt(JSON.stringify({ ...parsed, tag: badTag.toString("base64") }))
    ).toThrow(CredentialEncryptionError);

    // Tamper ciphertext
    const badCt = Buffer.from(parsed.ct, "base64");
    badCt[0] ^= 0xff;
    expect(() =>
      service.decrypt(JSON.stringify({ ...parsed, ct: badCt.toString("base64") }))
    ).toThrow(CredentialEncryptionError);

    // Wrong key
    const wrongService = new CredentialEncryptionService({
      currentVersion: "v1",
      masterKey: wrongKey,
    });
    expect(() => wrongService.decrypt(encrypted.payload)).toThrow(
      CredentialEncryptionError
    );
  });

  it("supports versioned key rotation via legacyKeys and rejects invalid key lengths", () => {
    const oldService = new CredentialEncryptionService({
      currentVersion: "v0",
      masterKey: keyV0,
    });
    const oldEncrypted = oldService.encrypt("sk-ant-legacy");

    const rotatedService = new CredentialEncryptionService({
      currentVersion: "v1",
      masterKey: keyV1,
      legacyKeys: { v0: keyV0 },
    });

    expect(rotatedService.decrypt(oldEncrypted.payload)).toBe("sk-ant-legacy");

    expect(
      () =>
        new CredentialEncryptionService({
          currentVersion: "v1",
          masterKey: "too-short",
        })
    ).toThrow(CredentialEncryptionError);
  });

  it("fails safely when masterKey is missing rather than generating an ephemeral key", () => {
    const unconfigured = new CredentialEncryptionService({
      currentVersion: "v1",
      masterKey: "",
      legacyKeys: {},
    });
    expect(unconfigured.isConfigured()).toBe(false);
    expect(() => unconfigured.encrypt("gsk_test_123")).toThrow(
      CredentialEncryptionError
    );
  });

  it("persists decryption across separate service instances and re-encrypts on rotation", () => {
    const instance1 = new CredentialEncryptionService({
      currentVersion: "v1",
      masterKey: keyV0,
    });
    const encryptedV1 = instance1.encrypt("gsk_persistent_key");

    // Simulate backend restart with same persistent key
    const instance2 = new CredentialEncryptionService({
      currentVersion: "v1",
      masterKey: keyV0,
    });
    expect(instance2.decrypt(encryptedV1.payload)).toBe("gsk_persistent_key");
    expect(instance2.needsRotation(encryptedV1.payload)).toBe(false);

    // Rotate to v2 keeping v1 in legacyKeys
    const rotated = new CredentialEncryptionService({
      currentVersion: "v2",
      masterKey: keyV1,
      legacyKeys: { v1: keyV0 },
    });
    expect(rotated.needsRotation(encryptedV1.payload)).toBe(true);
    const reEncrypted = rotated.reEncrypt(encryptedV1.payload);
    expect(reEncrypted.version).toBe("v2");
    expect(rotated.needsRotation(reEncrypted.payload)).toBe(false);
    expect(rotated.decrypt(reEncrypted.payload)).toBe("gsk_persistent_key");
  });
});
