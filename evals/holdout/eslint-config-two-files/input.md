Repo: JS monorepo with 12 packages, clean tree on `main`.

File tree (excerpt):
```
.eslintrc.cjs                 // root config extended by every package
package.json                  // devDependencies: eslint, eslint-config-acme
packages/*/package.json       // 12 packages, each just "lint": "eslint ."
packages/*/src/...            // about 600 source files
```
Test command: `npm run lint --workspaces`.

User request: bump eslint-config-acme from 8 to 9 and adjust the root .eslintrc.cjs for its renamed rules. No package or source file should need to change; if lint reports fixable rule renames, they all come from the root config.
