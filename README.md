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

# Cursor-based pagination (Relay Connection spec)
query {
  leadsConnection(first: 5, serviceType: "delivery") {
    edges {
      cursor
      node { id name email services { key } }
    }
    pageInfo {
      hasNextPage hasPreviousPage
      startCursor endCursor
    }
    totalCount
  }
}

# Next page — pass endCursor as "after"
query {
  leadsConnection(first: 5, after: "<endCursor from previous page>") {
    edges { cursor node { id name } }
    pageInfo { hasNextPage endCursor }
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
service_types        (key PK, label)
leads                (id PK, name, email UNIQUE, mobile, postcode, timestamps)
lead_services        (lead_id FK, service_type_key FK, UNIQUE(lead_id, service_type_key))
lead_service_history (lead_id FK, service_type_key FK, action [added|removed], created_at)
```

**Why a join table over alternatives:**

| Approach | Pros | Cons |
|---|---|---|
| **Join table** (chosen) | Referential integrity enforced by FK; easy to filter/aggregate by service; adding a new service type is a single INSERT — no code change or migration needed | Extra join for queries; slightly more complex writes |
| **Enum column** | Simple schema; fast reads | Adding/removing a type requires a migration and a deploy; can't easily store per-interest metadata |
| **JSON/array column** | Flexible; single-table reads | No referential integrity; filtering requires scanning/GIN indexes; harder to evolve |

The join table is the most change-ready: a new service type (e.g. "catering") is a single row insert into `service_types` — no deployment, no migration, no code change.

## Audit trail for service interests

Every change to a lead's service interests is recorded in the `lead_service_history` table with an `added` or `removed` action and a timestamp. This happens:

- **On registration** — each selected service is logged as `added`
- **On update** — the `updateServices` mutation diffs current vs. desired services and logs both additions and removals atomically inside the same transaction

```graphql
# Update services for a lead (adds "payment", removes "pick-up")
mutation {
  updateServices(leadId: 1, services: ["delivery", "payment"]) {
    id services { key }
  }
}

# View the full change history
query {
  serviceHistory(leadId: 1) {
    serviceTypeKey action createdAt
  }
}
```

**Design note:** The audit table uses append-only INSERTs — no UPDATEs or DELETEs — so it forms an immutable log. At scale, this table could be partitioned by `created_at` or moved to an event stream (Kafka, SQS) for downstream analytics.

## Rate limiting on register

The `register` mutation is protected by an in-memory sliding-window rate limiter keyed by client IP (extracted from `X-Forwarded-For` or `remoteAddress`). Default: **10 requests per 60 seconds** per IP.

When the limit is exceeded, the API returns a `RATE_LIMITED` error with a `retryAfterMs` extension telling the client when to retry:

```json
{
  "errors": [{
    "message": "Too many requests. Try again in 42 seconds.",
    "extensions": { "code": "RATE_LIMITED", "retryAfterMs": 42000 }
  }]
}
```

**Trade-offs:**
- In-memory storage is fast and zero-dependency, but doesn't survive restarts and doesn't share state across multiple server instances.
- At 10x scale, this would be replaced with a Redis-backed limiter (e.g. `rate-limiter-flexible` with Redis) for distributed rate tracking.
- The limiter is injected as a dependency so it's easy to swap implementations and is bypassed in tests by default.

## Cursor-based pagination

The `leadsConnection` query implements the [Relay Connection spec](https://relay.dev/graphql/connections.htm) alongside the existing offset-based `leads` query:

| Approach | Query | Best for |
|---|---|---|
| **Offset** | `leads(limit, offset)` | Simple UIs, known page numbers |
| **Cursor** | `leadsConnection(first, after)` | Infinite scroll, stable paging, large datasets |

The cursor encodes `(created_at, id)` as a base64url string, giving a **stable, opaque token** that points to a specific position in the sorted result set. This means:

- **No skipped/duplicated rows** when new leads are inserted during pagination (unlike offset which shifts)
- **Constant-time performance** regardless of how deep into the dataset you page (offset must scan and skip rows)
- **Composable with filters** — service type filtering works with cursor paging

The existing offset-based `leads` query is preserved for backward compatibility.

## Correctness & idempotency

Duplicate leads are prevented at **two layers**:

1. **Database level** — `leads.email` has a `UNIQUE` constraint. Even if two requests arrive concurrently, PostgreSQL will reject the second insert.
2. **Application level** — the resolver catches the unique-violation error and returns a clear `CONFLICT` GraphQL error code so the caller knows the lead already exists and can decide how to proceed (rather than silently upserting or returning a generic 500).

Additional integrity measures:
- `lead_services` has a composite unique constraint on `(lead_id, service_type_key)` — a lead can't express interest in the same service twice.
- All writes in `register` and `updateServices` are wrapped in a database **transaction**, so either all rows are committed or none are (no partial registrations).
- Email is normalised to lowercase (`z.string().trim().toLowerCase()`) before insert, so `Jane@Example.com` and `jane@example.com` are treated as the same lead.

## Input validation & basic security

**Validation** is handled by a Zod schema (`src/validation/leadValidation.ts`) that runs before any database access:

| Field | Rule | Rationale |
|---|---|---|
| `name` | Trimmed, 1–200 chars | Prevents empty/whitespace-only names, guards against unreasonably large input |
| `email` | Trimmed, lowercase, RFC-compliant format | Catches typos; lowercase normalisation ensures idempotency |
| `mobile` | Australian mobile/landline regex `^(\+?61\|0)[2-478]\d{8}$` | Accepts `04xx`, `02xx`, `+614xx` etc. Rejects obviously invalid numbers |
| `postcode` | Exactly 4 digits | Australian postcodes are always 4 digits |
| `services` | Non-empty array of non-blank strings | At least one service required; blank entries rejected |

Validation errors are returned as structured `BAD_USER_INPUT` GraphQL errors with human-readable messages. Multiple failures are aggregated into a single response so the client can fix them in one pass.

**Injection prevention:**
- **SQL injection** — Knex.js uses parameterised queries for all user input. No raw string interpolation touches the database.
- **GraphQL injection** — Apollo Server parses and validates queries against the schema before resolvers execute. Unknown fields/types are rejected.

**Secrets in git:**
- `.env` is in `.gitignore`; credentials never reach the repository.
- `.env.example` contains placeholder values only, so new developers can copy it without leaking real secrets.
- No API keys, passwords, or tokens are hardcoded anywhere in the source.

## Performance hygiene

### N+1 prevention

The GraphQL `Lead` type includes a `services` field that resolves from a separate table. Without care, listing 20 leads would fire 20 individual queries for their services.

**How it's handled:**
- **List queries** (`leads`, `leadsConnection`) — the `LeadsPage` and `LeadsConnection` field resolvers collect all lead IDs on the page, then execute a **single** `WHERE lead_id IN (...)` query to fetch services for the entire batch. This is done in `getServicesForLeads()`.
- **Single lead** (`lead`) — a direct `WHERE lead_id = ?` query. No batching needed for a single record.

This keeps the query count at **2 per list request** (one for leads, one for services) regardless of page size.

### Indexing

Indexes are created in the migration to support the most common query patterns:

| Index | Table | Purpose |
|---|---|---|
| `idx_leads_created_at` | `leads` | Supports `ORDER BY created_at DESC` for both offset and cursor pagination |
| `idx_lead_services_service_type` | `lead_services` | Speeds up the `WHERE service_type_key = ?` subquery used for service-type filtering |
| `UNIQUE(email)` | `leads` | Enforces idempotency; also doubles as a lookup index |
| `UNIQUE(lead_id, service_type_key)` | `lead_services` | Prevents duplicate interests; also supports the `WHERE lead_id IN (...)` batch load |

### Pagination

Two approaches are provided (see [Cursor-based pagination](#cursor-based-pagination) above):

- **Offset** (`leads` query) — simple, supports page numbers, but degrades at large offsets and is unstable across inserts.
- **Cursor** (`leadsConnection` query) — stable and O(1) at any depth, ideal for infinite scroll or large datasets.

Both are capped at **100 items per page** (`MAX_PAGE_SIZE`) to prevent clients from accidentally requesting unbounded result sets.

## Operability

### Logging

The API uses [Pino](https://getpino.io/) for structured JSON logging:

- **Info level** — logs every successful registration with `leadId` and `email` for traceability.
- **Error level** — logs unexpected exceptions with full stack traces for diagnosis.
- **Silent in tests** — `NODE_ENV=test` suppresses all log output to keep test runs clean.
- **Structured format** — every log line is JSON with `level`, `time`, `pid`, and `msg` fields, making it trivial to pipe into log aggregators (Datadog, ELK, CloudWatch) in production.

### Error codes

All errors returned to clients use typed GraphQL `extensions.code` values so consumers can switch on them programmatically:

| Code | Meaning |
|---|---|
| `BAD_USER_INPUT` | Validation failure or invalid arguments |
| `CONFLICT` | Duplicate email — lead already exists |
| `RATE_LIMITED` | Too many registration requests from this IP |
| `INTERNAL_SERVER_ERROR` | Unexpected failure (logged server-side) |

## Migrations

Schema evolution is managed by **Knex migrations** (`src/db/migrations/`):

- Each migration is a timestamped TypeScript file with `up()` and `down()` functions, making changes reversible.
- Migrations run in order and are tracked in a `knex_migrations` table, so they're idempotent — running `npm run migrate` on an already-migrated database is a no-op.
- Initial seed data (the three service types) is included in the first migration rather than a separate seed step. This ensures a fresh `docker compose up && npm run migrate` gives you a working system in one command.
- The second migration adds the `lead_service_history` audit table independently, demonstrating additive schema evolution without touching existing tables.

**Why Knex migrations over raw SQL files:**
- TypeScript migrations are type-checked and can share constants with application code.
- `down()` functions provide a rollback path for each change.
- The migration lock prevents two processes from migrating concurrently.

**Roll back:** `npm run migrate:rollback` undoes the last batch.

## What I'd change at 10× scale

1. **Migrate offset consumers to cursors** — cursor-based pagination (`leadsConnection`) is implemented alongside the offset-based `leads` query. At scale, offset pagination would be deprecated and consumers migrated to cursors exclusively.
2. **DataLoader** — the current batch-load in `LeadsPage.items` and `LeadsConnection.edges` avoids N+1 for list queries, but a proper DataLoader would also cover nested resolution paths and cache within a request.
3. **Read replicas** — split read queries to replicas to reduce load on the primary.
4. **Connection pooling** (PgBouncer) — Knex's built-in pool is fine for a single Node process, but at scale a dedicated pooler handles connection limits better across multiple instances.
5. **Caching** — service types change rarely; a short TTL cache (Redis or in-memory) would eliminate repeated lookups.
6. **Distributed rate limiting** — the current in-memory rate limiter works for a single process; at scale, switch to Redis-backed sliding windows shared across instances.
7. **Audit trail offloading** — the `lead_service_history` table could be partitioned by date or streamed to an event bus (Kafka/SQS) for analytics without burdening the primary database.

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
| **Unit** | `tests/unit/rateLimit.test.ts` | Sliding-window rate limiter logic |
| **Unit** | `tests/unit/cursor.test.ts` | Cursor encode/decode round-trips and error handling |
| **Integration** | `tests/integration/leads.test.ts` | Resolvers via Apollo's `executeOperation` (in-process, no HTTP) |
| **Integration** | `tests/integration/serviceHistory.test.ts` | Audit trail + `updateServices` mutation |
| **Integration** | `tests/integration/cursorPagination.test.ts` | Cursor-based pagination, stability, filtering |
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
- Rate limiter is in-memory only (not distributed across instances)
- No DataLoader (batch loading is manual but present for list queries)
- Mobile validation regex is basic — a production system would use a library like `libphonenumber`
- No CI/CD pipeline

## AI Assistance

- **Where AI helped:** Cursor was used to scaffold the initial project structure, generate boilerplate (Docker Compose, Knex config), and draft test cases.
- **What I verified/changed:** All data modelling decisions, validation rules, error handling paths, and the N+1 batch-loading strategy were reviewed and adjusted. The test suite was extended to cover specific regression scenarios called out in the brief (required fields, new service types, pagination correctness).
- **Limitations:** AI-generated phone number regex needed manual adjustment for Australian formats. Initial GraphQL resolver structure needed restructuring to follow SRP properly.
