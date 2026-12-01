import type { Secret, VaultFile, VaultPayload } from "@/types/vault";
import { fromBase64, toBase64 } from "../crypto/encoding";
import { decryptBytes, encryptBytes, importAesKey, textToBytes, bytesToText } from "../crypto/encryption";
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
}

export class VaultService {
  private vault?: VaultFile;
  private dek?: CryptoKey;
  private payload?: VaultPayload;

  get isUnlocked(): boolean {
    return Boolean(this.vault && this.dek && this.payload);
  }

  getVaultId(): string {
    if (!this.vault) throw new Error("Vault is locked.");
    return this.vault.vaultId;
  }

  async create(password: string): Promise<string> {
    if (password.length < 12) {
      throw new Error("Use a master password with at least 12 characters.");
    }

    const salt = randomBytes(16);
    const rawKek = await deriveKek(password, salt);
    const kek = await importAesKey(rawKek);

    const rawDek = randomBytes(32);
    const dek = await importAesKey(rawDek);
    const vaultId = crypto.randomUUID();
    const now = new Date().toISOString();

    const keyEnvelope = await encryptBytes(
      rawDek,
      kek,
      aad(vaultId, "key-envelope")
    );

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

    const rawDek = await decryptBytes(
      vault.keyEnvelope.ciphertext,
      vault.keyEnvelope.iv,
      kek,
      aad(vault.vaultId, "key-envelope")
    );

    if (rawDek.length !== 32) throw new Error("Invalid vault encryption key.");

    const dek = await importAesKey(rawDek);
    const rawPayload = await decryptBytes(
      vault.payload.ciphertext,
      vault.payload.iv,
      dek,
      aad(vault.vaultId, "payload")
    );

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
  }
}
