Repo: tiny Node ESM package, clean tree on `master`, one commit.

File tree:
```
package.json
src/greet.js
```
Test command: `node --test`.

User request: add four independent modules src/m1.js..src/m4.js, each exporting a function f1..f4 returning its own number, each with a node:test file test/m<N>.test.js; the proving command per module is "node --test test/m<N>.test.js". These are 4 parallel nodes.
