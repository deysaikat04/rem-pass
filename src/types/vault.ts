export type SecretCategory =
  | "Password"
  | "API Key"
  | "Database"
  | "SSH Key"
  | "Private Note"
  | "Other";

export interface Secret {
  id: string;
  title: string;
  category: SecretCategory;
  username?: string;
  password?: string;
  url?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VaultPayload {
  secrets: Secret[];
  createdAt: string;
  updatedAt: string;
  accessControl?: {
    algorithm: "argon2id";
    salt: string;
    verifier: string;
  };
}

export interface KdfMetadata {
  algorithm: "argon2id";
  memorySize: number;
  iterations: number;
  parallelism: number;
  salt: string;
}

export interface EncryptedValue {
  algorithm: "AES-256-GCM";
  iv: string;
  ciphertext: string;
}

export interface VaultFile {
  format: "SECRET_VAULT";
  version: 1;
  vaultId: string;
  kdf: KdfMetadata;
  keyEnvelope: EncryptedValue;
  payload: EncryptedValue;
}
