# Secret Vault knowledge base

Short orientation for coding tasks. Source code and `README.md` remain authoritative; verify implementation details in the referenced files before changing them.

## Project at a glance

- Next.js 14 App Router, React 18, TypeScript strict mode, Tailwind CSS.
- Local-first encrypted secret vault. There is no backend or cloud sync. `/` is the plan landing page, `/free` creates one encrypted vault file, `/paid` is the file-based multi-vault tier, and `/about` explains product/security boundaries. Paid is enabled globally by `NEXT_PUBLIC_ENABLE_PAID_TIER=true` (not payment enforcement). LocalStorage holds non-secret vault IDs/filenames, per-vault PIN preferences, theme choice, and the Free vault ID. Optional file-handle persistence is disabled unless `NEXT_PUBLIC_ENABLE_PERSISTENT_FILE_HANDLES=true`.
- Browser crypto uses Argon2id (`hash-wasm`) to derive a key-encryption key and AES-256-GCM to encrypt the data-encryption key and vault payload.
- The first time a vault is entered, the user creates a separate PIN (minimum 6 characters). Its salted Argon2id verifier is stored inside the encrypted payload and gates reveal/copy/delete actions, but not adding secrets; this is not a second encryption layer. Creating or resetting it immediately writes the encrypted vault or exports an updated file.
- By default, reveal/copy/delete prompt for the PIN. A per-vault preference can skip those prompts on this device; LocalStorage stores only that boolean preference, never the PIN.
- Vault data is held in memory while unlocked, then serialized to a user-selected or downloaded encrypted `.vault` file. Secret contents are not persisted in browser databases.
- Production PWA support is implemented with `public/manifest.webmanifest`, `public/sw.js`, an offline fallback page, and a service-worker registration component. The app shell caches `/`, `/free`, `/paid`, and `/about`; the cache allowlist excludes vault/user data; app icons are not included.
- This is an MVP, not an audited password manager. Security claims and operating guidance are in `README.md`.

## Code map and data flow

| Area | Location | Responsibility |
| --- | --- | --- |
| Route and page shell | `src/app/` | App Router landing, `/free`, `/paid`, `/about`, shared layout, and global styles |
| Main UI | `src/components/VaultHome.tsx` | Create/open/unlock/save/lock flow, in-memory service lifecycle, search and secret list |
| PWA registration | `src/components/ServiceWorkerRegistration.tsx` | Registers the service worker in production |
| Entry form | `src/components/SecretForm.tsx` | Collects a secret and hands it to the vault UI |
| Vault operations | `src/services/vault/vault-service.ts` | Validates format/payload; creates, unlocks, mutates, encrypts, and locks vault state |
| Crypto | `src/services/crypto/` | Argon2id parameters/key derivation, AES-GCM, and base64 encoding |
| File I/O | `src/services/storage/file-storage.ts` | File System Access API and download fallback |
| Free vault preference | `src/services/storage/free-vault-preference.ts` | Stores only the public ID for the one Free vault in localStorage; encrypted contents remain in a file |
| Recent vaults | `src/services/storage/recent-vaults.ts` | Persists a small list of public vault IDs and filenames in LocalStorage; never stores handles or contents |
| Persistent file handles | `src/services/storage/persistent-file-handles.ts` | Feature-flagged IndexedDB storage for user-selected handles only; never stores vault contents |
| PWA shell | `public/manifest.webmanifest`, `public/sw.js`, `public/offline.html` | Install metadata, restricted offline caching, and offline fallback |
| Types | `src/types/vault.ts` | Secret, payload, KDF metadata, and version 1 envelope types |

Typical flow: UI asks `VaultService` to create/unlock; service decrypts/encrypts; UI passes serialized ciphertext to the selected file helper. Free uses one vault file; Paid uses selected files and encrypted downloads.

Recent vault selection is remembered between visits. When the persistent-handle flag is enabled, Free and Paid can retrieve a selected handle from IndexedDB on supported browsers and check/request permission; if unavailable, the existing file picker is used. The database contains only file handles, never encrypted vault contents. Browsers without the File System Access API require a file selection each time.

## Invariants to preserve

- Keep all secret fields inside the encrypted payload; envelope metadata (including format/version, vault ID, KDF settings and salt) is visible.
- The PIN is a user-interface action gate. Do not describe it as additional file encryption; the master password remains the file's cryptographic protection.
- AES-GCM uses a fresh 12-byte IV per encryption and authenticates purpose- and vault-specific AAD (`SECRET_VAULT:1:<vaultId>:<purpose>`). Keep key-envelope and payload purposes distinct.
- The DEK is random; the Argon2id-derived key encrypts the DEK. Current KDF settings are 64 MiB, 3 iterations, parallelism 1; format validation currently requires these exact values.
- Validate untrusted imported JSON and bound file/payload sizes before expensive processing. Keep format version changes explicit and compatible with migration needs.
- Do not add plaintext persistence, network transmission, logging, or analytics for secret values without a deliberate security review.
- Recent-vault LocalStorage may contain filenames and vault IDs only. Never store `FileSystemHandle` objects, passwords, or vault contents there.
- Never store encrypted vault contents, master passwords, PINs, or plaintext secret fields in IndexedDB.
- Separate IndexedDB file-handle persistence is opt-in and stores only user-selected handles keyed by public vault ID.
- `lock()` clears service references and the UI clears displayed secrets/password/search/revealed values. Browser memory cannot guarantee secure erasure.

## Developer workflow

- Install dependencies: `npm install`
- Run locally: `npm run dev`
- Production build: `npm run build`; serve it with `npm start`
- TypeScript uses `@/*` mapped to `src/*` (`tsconfig.json`).
- The `lint` script is `next lint`; check the installed Next version's support if it fails.
- No test suite is currently defined in `package.json`.

## Sensitive and generated files

- Never read, summarize, or include contents from user `.vault` files in notes, logs, or responses. Their contents are encrypted, but the file is user data.
- `node_modules/`, `.next/`, and generated build output are not project knowledge sources.
- Keep this document factual and short. Amend it when verified architecture or workflow changes; remove stale notes rather than accumulating history.
