# Brighte Eats — Expression of Interest API

A GraphQL API and dashboard for collecting and managing expressions of interest for Brighte Eats.

## How to run

**Prerequisites:** Docker, Node.js >= 18

```bash
# 1. Clone and install
git clone <repo-url> && cd brighte-eats
npm install

# 2. Start PostgreSQL
docker compose up -d

# 3. Copy env and run migrations
cp .env.example .env
npm run migrate

# 4. Start the API server
npm run dev
# → GraphQL playground at http://localhost:4000

# 5. Start the frontend (in a second terminal)
cd frontend && npm install && npm run dev
# → Dashboard at http://localhost:5173

# 6. Run tests (requires DB to be running)
npm test

# 7. Run smoke test (requires API server running)
npm run smoke
```

### Frontend

The `frontend/` directory contains a React + TypeScript dashboard (Vite) with three views:

- **Dashboard** — paginated leads table with service type filter dropdown, click a row for detail
- **Lead Detail** — full contact info, service interests, timestamps
- **Register Interest** — form to submit an EOI with live validation feedback

### Example queries

```graphql
# Register a lead
mutation {
  register(
    name: "Jane Doe"
    email: "jane@example.com"
    mobile: "0412345678"
    postcode: "2000"
    services: ["delivery", "pick-up"]
  ) {
    id
    name
    services { key }
  }
}

# Paginated list, filtered by service
query {
  leads(limit: 10, offset: 0, serviceType: "delivery") {
    items { id name email services { key } createdAt }
    total limit offset
  }
}

# Single lead
query {
  lead(id: 1) {
    id name email mobile postcode
    services { key createdAt }
  }
}
```

## Why I chose PostgreSQL / Knex / Apollo Server

| Choice | Reason |
|---|---|
| **PostgreSQL** | Production-grade relational DB. Excellent for referential integrity (foreign keys, unique constraints), indexing, and transactional guarantees — all of which are important for lead data correctness. |
| **Knex.js** | Lightweight query builder rather than a full ORM. Gives direct control over generated SQL while still providing migration tooling and parameterised queries (injection-safe by default). Avoids the "magic" and N+1 pitfalls of heavier ORMs. |
| **Apollo Server 4** | De-facto standard for GraphQL in Node/TS. Standalone mode keeps the setup minimal (no Express needed), and `executeOperation` makes integration testing straightforward without spinning up an HTTP server. |
| **Zod** | Schema-based input validation that produces clear error messages. Colocates validation rules with TypeScript types for safety. |

## Data modelling trade-offs

### Approach chosen: normalised join table

```
service_types (key PK, label)
leads         (id PK, name, email UNIQUE, mobile, postcode, timestamps)
lead_services (lead_id FK, service_type_key FK, UNIQUE(lead_id, service_type_key))
```

**Why a join table over alternatives:**

| Approach | Pros | Cons |
|---|---|---|
| **Join table** (chosen) | Referential integrity enforced by FK; easy to filter/aggregate by service; adding a new service type is a single INSERT — no code change or migration needed | Extra join for queries; slightly more complex writes |
| **Enum column** | Simple schema; fast reads | Adding/removing a type requires a migration and a deploy; can't easily store per-interest metadata |
| **JSON/array column** | Flexible; single-table reads | No referential integrity; filtering requires scanning/GIN indexes; harder to evolve |

The join table is the most change-ready: a new service type (e.g. "catering") is a single row insert into `service_types` — no deployment, no migration, no code change.

## Idempotency approach

- **Unique constraint on `email`**: prevents duplicate leads at the database level.
- On conflict, the API returns a clear `CONFLICT` error rather than silently upserting, so the caller knows the lead already exists and can decide how to proceed.
- `lead_services` has a composite unique constraint on `(lead_id, service_type_key)` to prevent duplicate service interests.

## What I'd change at 10× scale

1. **Cursor-based pagination** — offset pagination degrades at large offsets. A cursor on `(created_at, id)` would give stable, performant paging.
2. **DataLoader** — the current batch-load in `LeadsPage.items` avoids N+1 for list queries, but a proper DataLoader would also cover nested resolution paths and cache within a request.
3. **Read replicas** — split read queries to replicas to reduce load on the primary.
4. **Connection pooling** (PgBouncer) — Knex's built-in pool is fine for a single Node process, but at scale a dedicated pooler handles connection limits better across multiple instances.
5. **Caching** — service types change rarely; a short TTL cache (Redis or in-memory) would eliminate repeated lookups.
6. **Rate limiting** — add per-IP or per-email rate limiting on the `register` mutation to prevent abuse.
7. **Audit trail** — an `lead_service_history` table to track when interests are added/removed.

## Deliverables checklist

| Deliverable | Status | Location |
|---|---|---|
| GitHub repo with incremental commits | ✅ | — |
| README | ✅ | This file |
| Run instructions (docker-compose, .env.example) | ✅ | [How to run](#how-to-run) |
| Database migrations | ✅ | `src/db/migrations/` |
| Tests — required field regression | ✅ | See below |
| Tests — new service type regression | ✅ | See below |
| Tests — pagination/sorting regression | ✅ | See below |
| Design notes & 10× scale | ✅ | [Trade-offs](#data-modelling-trade-offs), [10× scale](#what-id-change-at-10-scale) |

### Testing approach

Three test suites, each with a distinct scope:

| Suite | File | What it covers |
|---|---|---|
| **Unit** | `tests/unit/validation.test.ts` | Zod schema validation in isolation — no DB or server needed |
| **Integration** | `tests/integration/leads.test.ts` | Resolvers via Apollo's `executeOperation` (in-process, no HTTP) |
| **E2E** | `tests/e2e/brighte-eats.e2e.test.ts` | Full HTTP lifecycle — boots a real server, sends HTTP POST requests |

### Regression coverage

**If a required field becomes optional:**
- Unit tests reject empty/invalid `name`, `email`, `mobile`, `postcode`, and empty `services[]`
- E2E `it.each` validates all five fields over HTTP and asserts the GraphQL schema itself rejects missing arguments

**If a new service type is added:**
- Integration + E2E tests confirm an unknown service type (e.g. `"catering"`) is rejected
- Both suites then INSERT a new row into `service_types` at runtime, register a lead with it, and verify it works — proving new types need zero code changes

**If leads pagination/sorting breaks:**
- Integration tests verify limit/offset, default pagination, empty pages beyond total, and max page-size capping
- E2E test seeds 8 leads, walks through 3 pages, asserts no ID overlap between pages, confirms `createdAt` descending order across all pages, and verifies filtering combined with pagination returns correct totals

## TODOs / known gaps

- No authentication or authorisation (the dashboard is open)
- No cursor-based pagination (offset-only)
- No rate limiting on register
- No DataLoader (batch loading is manual but present for list queries)
- Mobile validation regex is basic — a production system would use a library like `libphonenumber`
- No CI/CD pipeline

## AI Assistance

- **Where AI helped:** Cursor was used to scaffold the initial project structure, generate boilerplate (Docker Compose, Knex config), and draft test cases.
- **What I verified/changed:** All data modelling decisions, validation rules, error handling paths, and the N+1 batch-loading strategy were reviewed and adjusted. The test suite was extended to cover specific regression scenarios called out in the brief (required fields, new service types, pagination correctness).
- **Limitations:** AI-generated phone number regex needed manual adjustment for Australian formats. Initial GraphQL resolver structure needed restructuring to follow SRP properly.
