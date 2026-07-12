# Credo Health: FHIR Migration Tool

ETL + viewer that pulls patients and observations from the [HAPI FHIR R4](https://hapi.fhir.org/baseR4) public sandbox and stores them in a local SQLite database.

**Requires Node 18+**

---

## Setup

```bash
# Install dependencies for both apps
cd backend && npm install
cd ../frontend && npm install
```

> `better-sqlite3` compiles a native binary on install — this is expected.

---

## Run

Open two terminals:

```bash
# Terminal 1 — backend (port 3000)
cd backend
npm run dev
```

```bash
# Terminal 2 — frontend (port 5173)
cd frontend
npm run dev
```

Then open [http://localhost:5173](http://localhost:5173) and click **Run Migration**.

The SQLite database is written to `backend/data.db` (git-ignored).

---

## Test

```bash
cd backend
npm test
```
---

## Project structure

```
backend/
  src/
    db.ts          # SQLite setup (better-sqlite3)
    fhirClient.ts  # axios instance with retry/backoff
    transform.ts   # pure FHIR → internal schema mapping
    migrator.ts    # ETL: fetch patients + observations, upsert to DB
    server.ts      # Express routes (/api/patients, /api/migrate)
    index.ts       # app.listen entrypoint
  tests/
    transform.test.ts
    api.test.ts

frontend/
  src/
    App.tsx        # patient list, observations panel, Run Migration
    App.css
```

---

## What I'd improve/add

- **Proper logging** — replace `console.error` with a structured logger (e.g. `pino`) with log levels, request IDs, and timestamps
- **Improved UI** — pagination for large patient lists, sortable/filterable observation table, error boundaries, responsive layout
- **Docker** — single `docker-compose up` to run both services without a local Node install

---

## Use of AI

- **Plan validation** — used AI to review the architecture and catch edge cases (e.g. FK instability on re-runs, missing `_count` on observation queries) before writing any code
- **Scaffolding** — boilerplate for Express, better-sqlite3 schema, axios-retry config, and Vite proxy generated via AI, then reviewed and adjusted
- **Test cases** — AI wrote the Jest suite (`transform.test.ts`, `api.test.ts`) based on explicit instructions covering happy paths, null-safe fallbacks, and idempotency
