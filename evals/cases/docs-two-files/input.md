Repo: Python CLI `tidyq`, clean tree on `main`.

File tree (excerpt):
```
README.md
CHANGELOG.md
tidyq/cli.py
tidyq/config.py
tests/test_cli.py
pyproject.toml
```
Test command: `pytest -q`.

User request: the `--max-age` option was renamed to `--older-than` in the last release but README.md and CHANGELOG.md still describe the old name. Update the docs only; the code and tests are already correct.
