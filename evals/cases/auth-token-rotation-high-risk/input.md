Repo: Node/TypeScript SaaS backend, clean tree on `main`.

File tree (excerpt):
```
src/auth/session.ts        // issues and validates session tokens (core auth logic)
src/auth/middleware.ts     // express middleware, calls session.ts
src/auth/session.test.ts
src/web/ProfileMenu.tsx    // shows the user menu, unrelated to token logic
src/web/ProfileMenu.test.tsx
docs/security.md           // describes the session lifetime
package.json
```
Test command: `npm test -- <path>` for one file.

User request: implement refresh-token rotation: every refresh issues a new token and invalidates the old one, and reuse of an old token revokes the whole session family. This is in src/auth/session.ts and its tests. While you are there, make ProfileMenu show a "Signed out on reuse" toast variant and update docs/security.md.
