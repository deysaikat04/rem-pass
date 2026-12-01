import { argon2id } from "hash-wasm";

export const KDF_CONFIG = {
  memorySize: 65536, // KiB = 64 MiB
  iterations: 3,
  parallelism: 1,
  hashLength: 32
} as const;

export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export async function deriveKek(
  password: string,
  salt: Uint8Array,
  config = KDF_CONFIG
): Promise<Uint8Array> {
  const result = await argon2id({
    password,
    salt,
    memorySize: config.memorySize,
    iterations: config.iterations,
    parallelism: config.parallelism,
    hashLength: KDF_CONFIG.hashLength,
    outputType: "binary"
  });

  if (!(result instanceof Uint8Array) || result.length !== 32) {
    throw new Error("Argon2id key derivation failed.");
  }

  return result;
}
