Repo: React + TypeScript SPA, clean tree on `main`.

File tree (excerpt):
```
src/views/GuidesView.tsx
src/views/InstructionsView.tsx
src/views/RolesView.tsx
src/views/TacticsView.tsx
src/views/__tests__/GuidesView.test.tsx
src/views/__tests__/InstructionsView.test.tsx
src/views/__tests__/RolesView.test.tsx
src/views/__tests__/TacticsView.test.tsx
src/components/Spinner.tsx
src/components/EmptyState.tsx
```
Test command: `npm test -- src/views/__tests__/<Name>View.test.tsx` for one view, `npm test` for all.

User request: each of the four views fetches its own data with a hook. Add a loading state (Spinner), an error state with a retry button, and an empty state (EmptyState) to GuidesView, InstructionsView, RolesView and TacticsView. Extend each view's test file to cover the three states. Spinner and EmptyState already exist and must not change.
