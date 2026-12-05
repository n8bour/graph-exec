Repo: Django app with a React frontend, clean tree on `main`.

File tree (excerpt):
```
accounts/models.py             // Profile model
accounts/migrations/0012_profile_locale.py
accounts/serializers.py        // ProfileSerializer
accounts/tests/test_profile_api.py
web/src/api/profile.ts         // typed client for /api/profile
web/src/pages/Settings.tsx     // settings form
```
Test command: `pytest accounts -q` and `npm --prefix web test`.

User request: let users store an IANA timezone on their profile (default "UTC"): add the model field and migration, expose it in the serializer, add it to the TS client type and to the settings form, plus an API test. Nothing sensitive, it is only used to render dates.
