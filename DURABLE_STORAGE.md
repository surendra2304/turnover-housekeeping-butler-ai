# Optional PostgreSQL storage

The app uses the SQLite file in `BOARD_DB` when `DATABASE_URL` is unset.
To keep the board across application restarts, use a dedicated UTF-8 PostgreSQL
database and set `DATABASE_URL` in the service's secret environment settings.
Use the internal/private connection URL when the app and database share a
trusted private network. For an external database use the provider's required
TLS settings. Never commit or log a live database URL.

The application initializes the schema on startup. An unreachable or invalid
configured database stops startup; it does not silently fall back to SQLite.
Switching from SQLite starts with a fresh board on the empty database. It does
not import previously stored demo records; plan an explicit, reviewed import
if retaining any old data is required.

Writes use a transaction-level advisory lock, equivalent to the original SQLite
single-writer design. The AI request runs outside that lock. Board snapshots
read under one repeatable-read transaction so ETags and data agree. This is a
small demo, not a production load or retention benchmark. Configure the
database's retention and backups separately.

Run the default tests with `python -m unittest discover -s tests -v`. To include
the PostgreSQL restart and simultaneous-claim check, install `requirements.txt`
and set `BUTLER_TEST_POSTGRES_URL` to a disposable UTF-8 database; the test
creates and drops its own schema. Do not use a live database for tests.

## One-time shared demo import

Before pointing the live service to the new database, save the shared board's
`/api/board` response (header `X-Turnover-Board: shared`) to a private file.
With `DATABASE_URL` set privately for the **new** database, run
`python import_board.py /path/to/private-snapshot.json`. Do not add the
snapshot to the repository or the deployment build. The importer copies
public rooms, request history, and tasks atomically, preserving IDs and links.
Repeating an exact import is a no-op. A differing existing shared board,
including one already seeded by a visitor, is never overwritten.
Do not use a Practice board file.

The board response does not expose old booking events, their per-room
ordering timestamps, request timestamps, practice sessions, or share links.
The import does not restore those. Pause any other booking-event producers
until the migration is complete; prevent replay of old booking events when
bringing a real upstream integration back online.

When no external connection is available, set the private
`BOARD_IMPORT_SNAPSHOT` environment variable together with `DATABASE_URL`
before starting the first web process. Use compact JSON, or the literal
prefix `base64:` followed by standard base64-encoded JSON, under 96 KiB.
The startup process imports before binding the HTTP port, prints only an
outcome label, and fails closed on invalid or conflicting data. A durable
fingerprint lets the same snapshot be left in the environment across a
restart without changing newer work. Clear this variable after verifying
the import; it is not needed for future restarts.
