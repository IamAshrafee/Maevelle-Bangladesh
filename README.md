# Maevelle Bangladesh

Maevelle is currently in solo, heavy-development mode. Read the
[development working policy](docs/development-working-policy.md) before making
changes, and use the [engineering standards](docs/engineering-standards.md) for
backend and frontend implementation. Repository-level agent instructions are
defined in [`AGENTS.md`](AGENTS.md).

For local development, start Docker Desktop and run `run_dev.cmd` on Windows or
`./run_dev.command` on macOS. These launch `pnpm dev`, which waits for PostgreSQL,
builds the backend workspace packages, and applies pending migrations before
starting the API, Worker, Admin, and Storefront. Setup failures stop startup;
existing database data is preserved. Use Node.js 24.x and pnpm 11.19.0 (the
versions required by the root `package.json`), with workspace dependencies
installed using `pnpm install`.

Open the Storefront at `http://localhost:3000` and Admin at
`http://localhost:3001/admin`. The API listens on `http://127.0.0.1:3002`.
An empty database also needs an initial Owner via `pnpm bootstrap:owner` before
staff can sign in; startup does not create accounts or seed sample data.

For an update to the live site, follow the
[production release procedure](infrastructure/production/README.md#routine-production-release).
The same runbook records the server setup and previous releases.
