# Quickstart: Validar Persistência de Operações

## Prerequisites

- Node.js 24 LTS (the current environment was verified with v24.21.0).
- Dependencies installed from the repository lockfile.
- No MySQL server or OpenRouter credentials are required for store/tool tests.

## Validate the SQLite store and tools

Run the targeted integration tests with an isolated in-memory database:

```sh
node --import tsx --test \
  src/store/sqlite-ops-store.test.ts \
  src/agents/tools.test.ts
```

Expected outcomes:

- The schema initializes more than once without destroying existing rows.
- Repeating the Mercadinho seed does not duplicate its services, alerts, incidents, or
  runbooks.
- Five services, six alerts (three firing and three resolved), and the expected runbooks are
  available.
- Open/list/resolve incident behavior, default and explicit filters, severity compatibility,
  invalid CHECK values, and missing runbooks are covered.
- Tests close each store and do not share database state.

## Validate the full project

```sh
npm run typecheck
npm test
```

Both commands must pass before committing. The benchmark remains backed by the isolated
in-memory adapter and does not read or write the persistent database.

## Optional persistent-file smoke test

Set `OPSPILOT_DB` to a disposable path and start the application using the repository's normal
run command. Restart it with the same path and verify the seeded operations remain available.
The default path is `./data/opspilot.db`; files under `data/` are ignored by Git.

Do not use production or pre-existing database files for this smoke test. This feature does not
define a MySQL-to-SQLite migration.
