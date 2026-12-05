Repo: React storefront, clean tree on `main`.

File tree (excerpt):
```
src/components/Button.tsx
src/components/Button.module.css
src/components/Card.tsx
src/styles/tokens.css
package.json
```
Test command: `npm run test` (jest + testing-library) and `npm run lint`.

User request: the primary button's hover background is too light; use the existing `--color-brand-700` token from tokens.css instead of the hard-coded #6a8dff in Button.module.css.
