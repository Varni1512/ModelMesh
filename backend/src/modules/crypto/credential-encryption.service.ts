import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/errors.js";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const KEY_LENGTH_BYTES = 32;
const AAD = Buffer.from("modelmesh:byok:v1", "utf8");

export interface EncryptedEnvelope {
  v: string;
  iv: string;
  tag: string;
  ct: string;
}

export interface EncryptionResult {
  version: string;
  payload: string;
}

export class CredentialEncryptionError extends AppError {
  constructor(message = "Credential encryption operation failed.") {
    super(message, 500, "CREDENTIAL_ENCRYPTION_ERROR");
  }
}

export interface CredentialEncryptionOptions {
  currentVersion?: string;
  masterKey?: string;
  legacyKeys?: Record<string, string>;
}

function decodeKeyMaterial(rawKey: string): Buffer {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    throw new CredentialEncryptionError("Encryption master key is missing.");
  }

  let keyBuf: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    keyBuf = Buffer.from(trimmed, "hex");
  } else {
    keyBuf = Buffer.from(trimmed, "base64");
  }

  if (keyBuf.length !== KEY_LENGTH_BYTES) {
    throw new CredentialEncryptionError(
      "Encryption key must be exactly 32 bytes (64 hex chars or base64)."
    );
  }

  return keyBuf;
}

/**
 * Provides versioned AES-256-GCM authenticated encryption for tenant BYOK credentials.
 */
export class CredentialEncryptionService {
  private readonly currentVersion: string;
  private readonly keys = new Map<string, Buffer>();

  constructor(options: CredentialEncryptionOptions = {}) {
    this.currentVersion =
      options.currentVersion ?? env.encryption.keyVersion;
    const rawMaster = options.masterKey ?? env.encryption.masterKey;
    if (rawMaster && rawMaster.trim().length > 0) {
      this.keys.set(this.currentVersion, decodeKeyMaterial(rawMaster));
    }

    const legacy = options.legacyKeys ?? env.encryption.legacyKeys;
    for (const [version, keyStr] of Object.entries(legacy)) {
      if (keyStr && keyStr.trim().length > 0) {
        this.keys.set(version, decodeKeyMaterial(keyStr));
      }
    }
  }

  public isConfigured(): boolean {
    return this.keys.has(this.currentVersion);
  }

  public getCurrentVersion(): string {
    return this.currentVersion;
  }

  public needsRotation(payload: string): boolean {
    try {
      const parsed = JSON.parse(payload) as Partial<EncryptedEnvelope>;
      return parsed.v !== this.currentVersion;
    } catch {
      return false;
    }
  }

  public reEncrypt(payload: string): EncryptionResult {
    const plaintext = this.decrypt(payload);
    return this.encrypt(plaintext);
  }

  public encrypt(plaintext: string): EncryptionResult {
    if (!plaintext) {
      throw new CredentialEncryptionError(
        "Cannot encrypt an empty credential."
      );
    }

    const key = this.keys.get(this.currentVersion);
    if (!key) {
      throw new CredentialEncryptionError(
        `CREDENTIALS_ENCRYPTION_KEY is not configured for version '${this.currentVersion}'.`
      );
    }

    const iv = randomBytes(IV_LENGTH_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv);
    cipher.setAAD(AAD);

    const ciphertext = Buffer.concat([
      cipher.update(plaintext, "utf8"),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    const envelope: EncryptedEnvelope = {
      v: this.currentVersion,
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
      ct: ciphertext.toString("base64"),
    };

    return {
      version: this.currentVersion,
      payload: JSON.stringify(envelope),
    };
  }

  public decrypt(payload: string): string {
    let envelope: EncryptedEnvelope;
    try {
      envelope = JSON.parse(payload) as EncryptedEnvelope;
    } catch {
      throw new CredentialEncryptionError("Malformed encrypted credential.");
    }

    if (
      !envelope ||
      typeof envelope.v !== "string" ||
      typeof envelope.iv !== "string" ||
      typeof envelope.tag !== "string" ||
      typeof envelope.ct !== "string"
    ) {
      throw new CredentialEncryptionError("Invalid encrypted credential format.");
    }

    const key = this.keys.get(envelope.v);
    if (!key) {
      throw new CredentialEncryptionError(
        `Unknown encryption key version '${envelope.v}'.`
      );
    }

    try {
      const iv = Buffer.from(envelope.iv, "base64");
      const tag = Buffer.from(envelope.tag, "base64");
      const ct = Buffer.from(envelope.ct, "base64");

      const decipher = createDecipheriv(ALGORITHM, key, iv);
      decipher.setAAD(AAD);
      decipher.setAuthTag(tag);

      const plaintext = Buffer.concat([decipher.update(ct), decipher.final()]);
      return plaintext.toString("utf8");
    } catch {
      throw new CredentialEncryptionError(
        "Credential decryption or integrity verification failed."
      );
    }
  }
}
