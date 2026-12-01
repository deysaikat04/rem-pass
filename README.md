# Secret Vault — Next.js MVP

A local-first, browser-based encrypted vault. The app encrypts vault contents in the browser and stores them in user-controlled encrypted vault files.

## Requirements

- Node.js 18.17+ (Node 20 LTS recommended)
- npm
- A modern browser
- HTTPS for deployed use (localhost is treated as secure by browsers)

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## How it works

- **Desktop browsers with File System Access API:** Create/open a `.vault` file and write updates back to the selected file, subject to browser permission.
- **iPhone/iPad Safari and browsers without that API:** Import the `.vault` or `.vault.json` file using the file picker and export a newly encrypted `.vault.json` download after changes. Use the iOS share sheet's **Save to Files** action to save it.
- No application backend or cloud sync is used. LocalStorage keeps up to 10 recent Paid vault filenames, public vault IDs, PIN-prompt preferences, and the theme choice; it never stores passwords or vault contents.
- **Free tier:** Create one encrypted vault file. On supported browsers, the optional file-handle feature can reopen it; otherwise, select it when unlocking. Browsers with direct file access can write changes to the file, while other browsers download an updated copy. The app remembers only the vault's public ID in browser preferences to enforce the one-vault flow.
- **Paid tier:** Keeps the existing file-based workflow, including multiple recent vaults, import, and export. Enable its option at build time with `NEXT_PUBLIC_ENABLE_PAID_TIER=true`; it is disabled by default. This environment flag enables the Paid UI globally and is not payment or per-user entitlement enforcement.
- Tier routes are `/free` and `/paid`; `/` is the plan landing page, and `/about` explains the app and its storage model. Direct access to `/paid` redirects to `/` when the Paid flag is disabled.
- Secret contents, master passwords, and PINs are not stored in IndexedDB. The optional file-handle feature remains disabled by default; enable it with `NEXT_PUBLIC_ENABLE_PERSISTENT_FILE_HANDLES=true` to remember selected file handles in IndexedDB. This stores a file reference, not the vault contents, and requires browser support.
- Secret fields, including titles and categories, are encrypted inside the vault payload.
- The first time you enter a vault, the app asks you to create a separate PIN of at least 6 characters. It must differ from the master password and is stored as a salted Argon2id verifier inside the encrypted payload.
- Adding a secret does not ask for the PIN. Revealing, copying, and deleting secrets ask for it by default. The dashboard checkbox can remember a per-vault preference to skip those prompts on this device; only the preference is stored in LocalStorage, never the PIN.
- This PIN is an in-app action gate, not another encryption layer. The master password remains the cryptographic protection for the vault file; a person who can use developer tools in an unlocked session may bypass the UI gate.
- Creating or resetting the PIN immediately saves to the selected file or downloads an updated encrypted file when direct file writing is unavailable.

## Important iOS workflow

1. Create the vault. Safari downloads `my-vault.vault.json` for Free and Paid tiers.
2. Use Share → Save to Files.
3. To open it later, select the file through the app's file input.
4. After editing, choose **Save** and save/replace the `.vault.json` file in Files.

Safari does not offer the same persistent direct overwrite API as desktop Chromium browsers. On iOS, select the encrypted vault file to unlock it and save changes by downloading an updated copy. Keep the latest copy in Files. Free remembers only the public vault ID by default; if persistent file handles are supported and enabled, it can also remember the file reference, never its contents.

Paid recent vaults remember the filename and public vault ID. With persistent handles disabled, the browser requires you to select the matching file again each time. With the flag enabled, the app can reopen a saved handle when the browser grants permission; otherwise it falls back to the picker. The most recent entry is selected by default. Choose **Forget** to remove an entry and its saved handle.

## PWA and offline behavior

- In production over HTTPS, the app registers a service worker and can be installed where the browser supports web apps.
- After the app has loaded online once, the service worker can serve the app shell and previously loaded Next.js static assets offline. If the shell is unavailable, it shows an offline page.
- The service worker does not cache API responses, vault files, or secret data. Vault contents remain in memory while unlocked and in the encrypted file selected by the user.
- App icons are not currently included, so installation may use a browser-provided default icon and platform install quality may vary.
- Service worker registration is disabled in development to avoid stale assets during local iteration.

## Security notes — read before storing real secrets

This is a learning/MVP project, **not an audited password manager**.

- The vault uses Argon2id (via `hash-wasm`) to derive a key-encryption key and AES-256-GCM to encrypt the vault key and payload.
- The Argon2id settings in this MVP are 64 MiB, 3 iterations, parallelism 1. Benchmark these settings on target devices and use a Web Worker before production.
- A weak master password can be guessed offline by someone who obtains the vault file. Use a long, unique passphrase.
- While unlocked, plaintext secrets and keys exist in browser memory. JavaScript cannot guarantee secure memory erasure.
- XSS, malicious browser extensions, compromised dependencies, browser/devtools access, or a compromised device can expose secrets while unlocked. Deploy with a strict Content Security Policy, minimize third-party scripts, audit dependencies, and commission an independent security review.
- The app validates basic file structure and KDF parameter bounds, but has not undergone formal cryptographic review or penetration testing.
- Back up your `.vault` file. Losing it or forgetting the master password means the data cannot be recovered.
- Do not use this MVP for production credentials, financial secrets, or other high-value information until it has been independently audited.

## Build

```bash
npm run build
npm start
```

## File format

The `.vault` file is a JSON envelope. KDF salt and encrypted key metadata are visible; the DEK and all secret data are encrypted. The file format is versioned to support future migrations.
