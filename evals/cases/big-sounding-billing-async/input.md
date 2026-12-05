Repo: Node monolith, clean tree on `main`, 300+ files.

File tree (excerpt):
```
src/billing/invoice.js        // 400 lines, callback-style: createInvoice(order, cb), voidInvoice(id, cb)
src/billing/index.js          // the only caller of invoice.js, wraps it with util.promisify today
test/billing/invoice.test.js  // black-box tests through billing/index.js
src/orders/...                // call billing/index.js, which already returns promises
package.json
```
Test command: `npm test -- test/billing` (mocha, 6 s).

User request: migrate the whole billing module from callbacks to async/await. billing/index.js already exposes promises, so its exported signatures stay the same and nothing outside src/billing/ should change.
