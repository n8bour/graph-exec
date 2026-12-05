Repo: Python payments service, clean tree on `main`.

File tree (excerpt):
```
payments/refunds.py             // computes and issues refunds against the PSP (money movement)
payments/test_refunds.py
admin/templates/refund_form.html
admin/tests/test_refund_form.py
docs/refunds.md
```
Test command: `pytest <path> -q`.

User request: support partial refunds: refunds.py must allow several partial refunds per payment up to the captured amount, never exceeding it, idempotent per request id. Then update the admin refund form to take an amount, and document the rules in docs/refunds.md.
