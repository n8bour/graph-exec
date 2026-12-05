Repo: TypeScript + React app, clean tree on `main`.

File tree (excerpt):
```
src/storage/tactics.ts           // new: persistence API saveTactic/listTactics/deleteTactic (localStorage-backed, typed)
src/storage/tactics.test.ts      // new
src/engine/tacticSerialize.ts    // new: toJSON/fromJSON with validation, uses the types exported from storage/tactics.ts
src/engine/tacticSerialize.test.ts
src/ui/TacticsPanel.tsx          // new: list + save/delete UI, calls the storage API
src/ui/TacticsPanel.test.tsx
e2e/saved-tactics.spec.ts        // new: playwright flow
```
Test command: `npm test -- <path>`, `npx playwright test e2e/saved-tactics.spec.ts`.

User request: add "saved tactics": a storage module with a typed API first (everything else codes against its exported types), then the engine serialization, the panel UI, and an e2e flow. Storage and its types define the contract; the other three only use it.
