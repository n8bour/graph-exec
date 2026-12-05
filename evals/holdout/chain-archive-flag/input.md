Repo: Kotlin Spring Boot service, clean tree on `main`.

File tree (excerpt):
```
src/main/kotlin/app/note/Note.kt              // entity
src/main/kotlin/app/note/NoteRepository.kt    // Spring Data repository
src/main/kotlin/app/note/NoteService.kt
src/main/kotlin/app/note/NoteController.kt
src/test/kotlin/app/note/NoteControllerTest.kt
src/main/resources/db/changelog/0042-notes.xml
```
Test command: `./gradlew test --tests 'app.note.*'`.

User request: let users archive a note. Add an `archived` boolean to Note (with a Liquibase changeset), a repository query that excludes archived notes by default, a service method, a PATCH /notes/{id}/archive endpoint, and a controller test. It is a soft flag on user-owned notes, no data is deleted.
