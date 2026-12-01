import { fromBase64, toBase64 } from "./encoding";

const encoder = new TextEncoder();

export async function importAesKey(rawKey: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptBytes(
  plaintext: Uint8Array,
  key: CryptoKey,
  additionalData: Uint8Array
): Promise<{ iv: string; ciphertext: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData,
      tagLength: 128
    },
    key,
    plaintext
  );

  return {
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext))
  };
}

export async function decryptBytes(
  ciphertext: string,
  iv: string,
  key: CryptoKey,
  additionalData: Uint8Array
): Promise<Uint8Array> {
  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: fromBase64(iv),
      additionalData,
      tagLength: 128
    },
    key,
    fromBase64(ciphertext)
  );

  return new Uint8Array(plaintext);
}

export function textToBytes(value: string): Uint8Array {
  return encoder.encode(value);
}

export function bytesToText(value: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(value);
}
