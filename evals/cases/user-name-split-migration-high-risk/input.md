Repo: Rails 7 app with PostgreSQL, clean tree on `main`.

File tree (excerpt):
```
db/migrate/20260101_add_names_to_users.rb   // new, to be written
db/schema.rb
app/models/user.rb
app/views/users/_card.html.erb
app/views/admin/users/index.html.erb
app/mailers/welcome_mailer.rb
spec/models/user_spec.rb
spec/mailers/welcome_mailer_spec.rb
```
Test command: `bundle exec rspec <path>`.

User request: split `users.name` into `first_name` and `last_name`. Write a reversible migration that backfills existing rows for 2M production users (names without spaces go to first_name), update the User model, and update the user card, the admin list and the welcome mailer to use the new columns. Keep `name` readable as a derived method.
