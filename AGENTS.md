# Project guidance

- For the project map, data flow, and security invariants, read [docs/knowledge-base.md](docs/knowledge-base.md). Read only the sections relevant to the task.
- Follow the established split: UI in `src/components/`, orchestration in `src/services/vault/`, browser file access in `src/services/storage/`, cryptography in `src/services/crypto/`, and shared models in `src/types/`.
- Treat cryptography and `.vault` serialization as security-sensitive. Preserve authenticated encryption, versioned format/AAD, and browser-only handling of plaintext. Never inspect or quote a user's `.vault` contents unless they specifically ask.
- Keep project guidance concise. Update the knowledge base when architecture, file format, security behavior, or developer workflow changes; don't duplicate source code or the README.

