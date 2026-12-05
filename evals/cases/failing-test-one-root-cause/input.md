Repo: Go service `ledger`, clean tree on `main`.

File tree (excerpt):
```
internal/money/round.go
internal/money/round_test.go
internal/invoice/total.go
internal/invoice/total_test.go
cmd/ledger/main.go
go.mod
```
Test command: `go test ./...`.

User request: `TestTotalWithTax` in internal/invoice fails with 100.01 != 100.00. I think the rounding helper in internal/money/round.go rounds half away from zero where it should do banker's rounding. Find the bug and fix it.
