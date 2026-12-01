import type { Secret, VaultFile, VaultPayload } from "@/types/vault";
import { fromBase64, toBase64 } from "../crypto/encoding";
import { decryptBytes, encryptBytes, importAesKey, textToBytes, bytesToText, toArrayBuffer } from "../crypto/encryption";
import { deriveKek, KDF_CONFIG, randomBytes } from "../crypto/key-derivation";

const aad = (vaultId: string, purpose: "key-envelope" | "payload") =>
  textToBytes(`SECRET_VAULT:1:${vaultId}:${purpose}`);

function assertString(value: unknown, name: string): asserts value is string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Invalid vault: ${name} is missing.`);
  }
}

function validateVault(input: unknown): asserts input is VaultFile {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("This is not a valid vault file.");
  }

  const value = input as Partial<VaultFile>;
  if (value.format !== "SECRET_VAULT" || value.version !== 1) {
    throw new Error("Unsupported vault format or version.");
  }

  assertString(value.vaultId, "vault ID");
  if (value.vaultId.length > 128) {
    throw new Error("Invalid vault: vault ID is too long.");
  }

  if (
    !value.kdf ||
    value.kdf.algorithm !== "argon2id" ||
    value.kdf.memorySize !== KDF_CONFIG.memorySize ||
    value.kdf.iterations !== KDF_CONFIG.iterations ||
    value.kdf.parallelism !== KDF_CONFIG.parallelism
  ) {
    throw new Error("Unsupported or invalid key-derivation settings.");
  }

  assertString(value.kdf.salt, "salt");

  for (const [name, encrypted] of [
    ["key envelope", value.keyEnvelope],
    ["payload", value.payload]
  ] as const) {
    if (!encrypted || encrypted.algorithm !== "AES-256-GCM") {
      throw new Error(`Invalid ${name}.`);
    }
    assertString(encrypted.iv, `${name} IV`);
    assertString(encrypted.ciphertext, `${name} ciphertext`);
  }

  // Bound encoded values before expensive processing.
  if (value.payload!.ciphertext.length > 70_000_000) {
    throw new Error("Vault file is too large.");
  }
}

function validatePayload(value: unknown): asserts value is VaultPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Decrypted vault payload is invalid.");
  }

  const payload = value as Partial<VaultPayload>;
  if (!Array.isArray(payload.secrets)) {
    throw new Error("Decrypted vault secrets are invalid.");
  }

  if (payload.secrets.length > 100_000) {
    throw new Error("Vault contains too many entries.");
  }

  for (const item of payload.secrets) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.id !== "string" ||
      typeof item.title !== "string" ||
      typeof item.category !== "string"
    ) {
      throw new Error("A secret entry has an invalid structure.");
    }
  }

  if (payload.accessControl !== undefined) {
    const accessControl = payload.accessControl;
    if (
      !accessControl ||
      accessControl.algorithm !== "argon2id" ||
      typeof accessControl.salt !== "string" ||
      typeof accessControl.verifier !== "string"
    ) {
      throw new Error("Vault access control is invalid.");
    }

    try {
      if (fromBase64(accessControl.salt).length !== 16 || fromBase64(accessControl.verifier).length !== 32) {
        throw new Error();
      }
    } catch {
      throw new Error("Vault access control is invalid.");
    }
  }
}

export class VaultService {
  private vault?: VaultFile;
  private dek?: CryptoKey;
  private payload?: VaultPayload;
  private masterPasswordFingerprint?: Uint8Array;

  get isUnlocked(): boolean {
    return Boolean(this.vault && this.dek && this.payload);
  }

  getVaultId(): string {
    if (!this.vault) throw new Error("Vault is locked.");
    return this.vault.vaultId;
  }

  get hasAccessPin(): boolean {
    return Boolean(this.payload?.accessControl);
  }

  async create(password: string): Promise<string> {
    if (password.length < 12) {
      throw new Error("Use a master password with at least 12 characters.");
    }

    const salt = randomBytes(16);
    const rawKek = await deriveKek(password, salt);
    this.masterPasswordFingerprint = await fingerprintKey(rawKek);
    const kek = await importAesKey(rawKek);
    rawKek.fill(0);

    const rawDek = randomBytes(32);
    const dek = await importAesKey(rawDek);
    const vaultId = crypto.randomUUID();
    const now = new Date().toISOString();

    const keyEnvelope = await encryptBytes(
      rawDek,
      kek,
      aad(vaultId, "key-envelope")
    );
    rawDek.fill(0);

    const payload: VaultPayload = {
      secrets: [],
      createdAt: now,
      updatedAt: now
    };

    const encryptedPayload = await encryptBytes(
      textToBytes(JSON.stringify(payload)),
      dek,
      aad(vaultId, "payload")
    );

    const vault: VaultFile = {
      format: "SECRET_VAULT",
      version: 1,
      vaultId,
      kdf: {
        algorithm: "argon2id",
        ...KDF_CONFIG,
        salt: toBase64(salt)
      },
      keyEnvelope: {
        algorithm: "AES-256-GCM",
        ...keyEnvelope
      },
      payload: {
        algorithm: "AES-256-GCM",
        ...encryptedPayload
      }
    };

    this.vault = vault;
    this.dek = dek;
    this.payload = payload;

    return JSON.stringify(vault, null, 2);
  }

  async unlock(content: string, password: string, expectedVaultId?: string | null): Promise<void> {
    if (content.length > 70_000_000) {
      throw new Error("Vault file is too large.");
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error("The selected file is not valid vault JSON.");
    }

    validateVault(parsed);
    const vault = parsed;
    if (expectedVaultId && vault.vaultId !== expectedVaultId) {
      throw new Error("That is not the selected recent vault file.");
    }

    const salt = fromBase64(vault.kdf.salt);
    if (salt.length !== 16) throw new Error("Invalid vault salt.");

    const rawKek = await deriveKek(password, salt);
    const kek = await importAesKey(rawKek);

    let rawDek: Uint8Array;
    try {
      rawDek = await decryptBytes(
        vault.keyEnvelope.ciphertext,
        vault.keyEnvelope.iv,
        kek,
        aad(vault.vaultId, "key-envelope")
      );
    } catch {
      rawKek.fill(0);
      throw new Error("Could not unlock the vault. Check the master password; if it is correct, the saved vault data may be damaged.");
    }

    if (rawDek.length !== 32) throw new Error("Invalid vault encryption key.");

    const dek = await importAesKey(rawDek);
    rawDek.fill(0);
    let rawPayload: Uint8Array;
    try {
      rawPayload = await decryptBytes(
        vault.payload.ciphertext,
        vault.payload.iv,
        dek,
        aad(vault.vaultId, "payload")
      );
    } catch {
      throw new Error("The vault key is valid, but the saved vault contents could not be decrypted. The vault data may be damaged.");
    }

    let payload: unknown;
    try {
      payload = JSON.parse(bytesToText(rawPayload));
    } catch {
      throw new Error("Vault contents could not be decoded.");
    }

    validatePayload(payload);

    this.vault = vault;
    this.dek = dek;
    this.payload = payload;
    this.masterPasswordFingerprint = await fingerprintKey(rawKek);
    rawKek.fill(0);
  }

  async setAccessPin(password: string): Promise<void> {
    if (!this.vault || !this.payload || !this.masterPasswordFingerprint) {
      throw new Error("Vault is locked.");
    }
    if (password.length < 6) {
      throw new Error("Use a PIN with at least 6 characters.");
    }

    const masterCandidate = await deriveKek(password, fromBase64(this.vault.kdf.salt));
    const candidateFingerprint = await fingerprintKey(masterCandidate);
    masterCandidate.fill(0);
    if (constantTimeEqual(candidateFingerprint, this.masterPasswordFingerprint)) {
      throw new Error("The PIN must be different from the master password.");
    }

    const salt = randomBytes(16);
    const accessKey = await deriveKek(password, salt);
    const verifier = await fingerprintKey(accessKey);
    accessKey.fill(0);
    this.payload.accessControl = {
      algorithm: "argon2id",
      salt: toBase64(salt),
      verifier: toBase64(verifier)
    };
  }

  async verifyAccessPin(password: string): Promise<boolean> {
    if (!this.payload?.accessControl) return false;
    const accessControl = this.payload.accessControl;
    const salt = fromBase64(accessControl.salt);
    const expected = fromBase64(accessControl.verifier);
    const candidate = await deriveKek(password, salt);
    const actual = await fingerprintKey(candidate);
    candidate.fill(0);
    return constantTimeEqual(actual, expected);
  }

  async resetAccessPin(masterPassword: string, nextAccessPassword: string): Promise<void> {
    if (!this.vault || !this.dek || !this.payload) {
      throw new Error("Vault is locked.");
    }

    const rawKek = await deriveKek(masterPassword, fromBase64(this.vault.kdf.salt));
    let rawDek: Uint8Array;
    try {
      rawDek = await decryptBytes(
        this.vault.keyEnvelope.ciphertext,
        this.vault.keyEnvelope.iv,
        await importAesKey(rawKek),
        aad(this.vault.vaultId, "key-envelope")
      );
    } catch {
      rawKek.fill(0);
      throw new Error("Master password is incorrect.");
    }
    if (rawDek.length !== 32) {
      rawDek.fill(0);
      rawKek.fill(0);
      throw new Error("Master password is incorrect.");
    }
    rawDek.fill(0);
    this.masterPasswordFingerprint = await fingerprintKey(rawKek);
    rawKek.fill(0);
    await this.setAccessPin(nextAccessPassword);
  }

  async save(): Promise<string> {
    if (!this.vault || !this.dek || !this.payload) {
      throw new Error("Vault is locked.");
    }

    this.payload.updatedAt = new Date().toISOString();

    const encryptedPayload = await encryptBytes(
      textToBytes(JSON.stringify(this.payload)),
      this.dek,
      aad(this.vault.vaultId, "payload")
    );

    this.vault.payload = {
      algorithm: "AES-256-GCM",
      ...encryptedPayload
    };

    return JSON.stringify(this.vault, null, 2);
  }

  getSecrets(): Secret[] {
    if (!this.payload) throw new Error("Vault is locked.");
    return structuredClone(this.payload.secrets);
  }

  addSecret(secret: Secret): void {
    if (!this.payload) throw new Error("Vault is locked.");
    this.payload.secrets.push(secret);
  }

  updateSecret(secret: Secret): void {
    if (!this.payload) throw new Error("Vault is locked.");
    this.payload.secrets = this.payload.secrets.map((item) =>
      item.id === secret.id ? secret : item
    );
  }

  deleteSecret(id: string): void {
    if (!this.payload) throw new Error("Vault is locked.");
    this.payload.secrets = this.payload.secrets.filter((item) => item.id !== id);
  }

  lock(): void {
    this.vault = undefined;
    this.dek = undefined;
    this.payload = undefined;
    this.masterPasswordFingerprint = undefined;
  }
}

async function fingerprintKey(key: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", toArrayBuffer(key)));
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  let difference = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index++) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return difference === 0;
}
