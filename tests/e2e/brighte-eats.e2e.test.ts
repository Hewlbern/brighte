import { ApolloServer } from "@apollo/server";
import { startStandaloneServer } from "@apollo/server/standalone";
import { Knex } from "knex";
import { LeadService } from "../../src/services/leadService";
import { createServer } from "../../src/index";
import {
  getTestDb,
  runMigrations,
  cleanDatabase,
  destroyTestDb,
} from "../helpers/testDb";

let db: Knex;
let server: ApolloServer;
let serverUrl: string;

async function gql(query: string, variables?: Record<string, unknown>) {
  const res = await fetch(serverUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await res.json()) as any;
  return { status: res.status, body };
}

beforeAll(async () => {
  db = await getTestDb();
  await runMigrations(db);
  const leadService = new LeadService(db);
  server = createServer(leadService);
  const { url } = await startStandaloneServer(server, {
    listen: { port: 0 },
  });
  serverUrl = url;
});

afterAll(async () => {
  await server.stop();
  await destroyTestDb();
});

beforeEach(async () => {
  await cleanDatabase(db);
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const REGISTER = `
  mutation Register($name: String!, $email: String!, $mobile: String!, $postcode: String!, $services: [String!]!) {
    register(name: $name, email: $email, mobile: $mobile, postcode: $postcode, services: $services) {
      id name email mobile postcode
      services { key createdAt }
      createdAt updatedAt
    }
  }
`;

const GET_LEAD = `
  query GetLead($id: Int!) {
    lead(id: $id) {
      id name email mobile postcode
      services { key }
      createdAt updatedAt
    }
  }
`;

const GET_LEADS = `
  query GetLeads($limit: Int, $offset: Int, $serviceType: String) {
    leads(limit: $limit, offset: $offset, serviceType: $serviceType) {
      items {
        id name email
        services { key }
        createdAt
      }
      total limit offset
    }
  }
`;

const GET_SERVICE_TYPES = `
  query { serviceTypes { key label } }
`;

function lead(overrides: Record<string, unknown> = {}) {
  return {
    name: "Alice Smith",
    email: "alice@example.com",
    mobile: "0412345678",
    postcode: "2000",
    services: ["delivery"],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// E2E: Full user journey
// ---------------------------------------------------------------------------

describe("E2E: Brighte Eats expression-of-interest flow", () => {
  it("walks through the complete lifecycle: register → query single → list → filter → paginate", async () => {
    // --- Step 1: Register a lead with one service ---
    const { status: s1, body: b1 } = await gql(REGISTER, lead());
    expect(s1).toBe(200);
    expect(b1.errors).toBeUndefined();

    const alice = b1.data.register;
    expect(alice.id).toEqual(expect.any(Number));
    expect(alice.name).toBe("Alice Smith");
    expect(alice.email).toBe("alice@example.com");
    expect(alice.mobile).toBe("0412345678");
    expect(alice.postcode).toBe("2000");
    expect(alice.services).toHaveLength(1);
    expect(alice.services[0].key).toBe("delivery");
    expect(alice.createdAt).toBeDefined();
    expect(alice.updatedAt).toBeDefined();

    // --- Step 2: Register a second lead with multiple services ---
    const { body: b2 } = await gql(
      REGISTER,
      lead({
        name: "Bob Jones",
        email: "bob@example.com",
        mobile: "0498765432",
        postcode: "3000",
        services: ["delivery", "pick-up", "payment"],
      })
    );
    expect(b2.errors).toBeUndefined();

    const bob = b2.data.register;
    const bobServiceKeys = bob.services.map((s: any) => s.key).sort();
    expect(bobServiceKeys).toEqual(["delivery", "payment", "pick-up"]);

    // --- Step 3: Query a single lead by ID —  returns full details with services ---
    const { body: b3 } = await gql(GET_LEAD, { id: alice.id });
    expect(b3.errors).toBeUndefined();
    expect(b3.data.lead.id).toBe(alice.id);
    expect(b3.data.lead.name).toBe("Alice Smith");
    expect(b3.data.lead.email).toBe("alice@example.com");
    expect(b3.data.lead.services).toEqual([{ key: "delivery" }]);

    // --- Step 4: Query a non-existent lead — returns null, no error ---
    const { body: b4 } = await gql(GET_LEAD, { id: 999999 });
    expect(b4.errors).toBeUndefined();
    expect(b4.data.lead).toBeNull();

    // --- Step 5: List all leads — newest first, both returned ---
    const { body: b5 } = await gql(GET_LEADS);
    expect(b5.errors).toBeUndefined();
    expect(b5.data.leads.total).toBe(2);
    expect(b5.data.leads.items).toHaveLength(2);
    expect(b5.data.leads.items[0].name).toBe("Bob Jones");
    expect(b5.data.leads.items[1].name).toBe("Alice Smith");

    // --- Step 6: Filter by service type — only "pick-up" leads ---
    const { body: b6 } = await gql(GET_LEADS, { serviceType: "pick-up" });
    expect(b6.errors).toBeUndefined();
    expect(b6.data.leads.total).toBe(1);
    expect(b6.data.leads.items[0].name).toBe("Bob Jones");

    // --- Step 7: Filter by "delivery" — both leads have it ---
    const { body: b7 } = await gql(GET_LEADS, { serviceType: "delivery" });
    expect(b7.errors).toBeUndefined();
    expect(b7.data.leads.total).toBe(2);
  });

  it("enforces pagination correctly across pages", async () => {
    for (let i = 0; i < 8; i++) {
      await gql(
        REGISTER,
        lead({
          name: `Lead ${String(i).padStart(2, "0")}`,
          email: `lead${i}@example.com`,
          services: i % 3 === 0 ? ["payment"] : ["delivery"],
        })
      );
    }

    const { body: page1 } = await gql(GET_LEADS, { limit: 3, offset: 0 });
    expect(page1.data.leads.items).toHaveLength(3);
    expect(page1.data.leads.total).toBe(8);
    expect(page1.data.leads.limit).toBe(3);
    expect(page1.data.leads.offset).toBe(0);

    const { body: page2 } = await gql(GET_LEADS, { limit: 3, offset: 3 });
    expect(page2.data.leads.items).toHaveLength(3);
    expect(page2.data.leads.total).toBe(8);

    const { body: page3 } = await gql(GET_LEADS, { limit: 3, offset: 6 });
    expect(page3.data.leads.items).toHaveLength(2);

    // Pages must not overlap
    const allIds = [
      ...page1.data.leads.items,
      ...page2.data.leads.items,
      ...page3.data.leads.items,
    ].map((l: any) => l.id);
    expect(new Set(allIds).size).toBe(8);

    // Sorted newest-first across pages
    const allTimestamps = [
      ...page1.data.leads.items,
      ...page2.data.leads.items,
      ...page3.data.leads.items,
    ].map((l: any) => l.createdAt);
    for (let i = 1; i < allTimestamps.length; i++) {
      expect(allTimestamps[i - 1] >= allTimestamps[i]).toBe(true);
    }

    // Filter + paginate — "payment" leads are indices 0, 3, 6 → 3 total
    const { body: filtered } = await gql(GET_LEADS, {
      limit: 2,
      offset: 0,
      serviceType: "payment",
    });
    expect(filtered.data.leads.total).toBe(3);
    expect(filtered.data.leads.items).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// E2E: Required-field regression guards
// ---------------------------------------------------------------------------

describe("E2E: required fields must not become optional", () => {
  // Validation layer: invalid values are rejected even when present
  it.each([
    ["name", { name: "" }],
    ["email (invalid)", { email: "not-an-email" }],
    ["mobile (too short)", { mobile: "123" }],
    ["postcode (non-numeric)", { postcode: "abcd" }],
    ["services (empty array)", { services: [] }],
  ])("rejects registration when %s is invalid", async (_label, override) => {
    const { status, body } = await gql(REGISTER, lead(override));
    expect(status).toBe(200);
    expect(body.errors).toBeDefined();
    expect(body.errors.length).toBeGreaterThan(0);
    expect(body.data).toBeNull();
  });

  // Schema layer: each field omitted individually.
  // If any field's `!` is removed from the schema, the corresponding test breaks.
  it.each([
    ["name", `mutation { register(email: "a@b.com", mobile: "0412345678", postcode: "2000", services: ["delivery"]) { id } }`],
    ["email", `mutation { register(name: "X", mobile: "0412345678", postcode: "2000", services: ["delivery"]) { id } }`],
    ["mobile", `mutation { register(name: "X", email: "a@b.com", postcode: "2000", services: ["delivery"]) { id } }`],
    ["postcode", `mutation { register(name: "X", email: "a@b.com", mobile: "0412345678", services: ["delivery"]) { id } }`],
    ["services", `mutation { register(name: "X", email: "a@b.com", mobile: "0412345678", postcode: "2000") { id } }`],
  ])("GraphQL schema rejects mutation when %s is omitted", async (_field, query) => {
    const { body } = await gql(query);
    expect(body.errors).toBeDefined();
    expect(body.errors.length).toBeGreaterThan(0);
  });

  // Response shape: all fields present and non-null on a successful registration
  it("register response includes all required fields as non-null", async () => {
    const { body } = await gql(REGISTER, lead());
    expect(body.errors).toBeUndefined();

    const registered = body.data.register;
    expect(registered.id).not.toBeNull();
    expect(registered.name).not.toBeNull();
    expect(registered.email).not.toBeNull();
    expect(registered.mobile).not.toBeNull();
    expect(registered.postcode).not.toBeNull();
    expect(registered.services).not.toBeNull();
    expect(registered.services.length).toBeGreaterThan(0);
    expect(registered.createdAt).not.toBeNull();
    expect(registered.updatedAt).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// E2E: Service type evolution
// ---------------------------------------------------------------------------

describe("E2E: service types can evolve without code changes", () => {
  it("rejects an unknown service type over HTTP", async () => {
    const { body } = await gql(REGISTER, lead({ services: ["drone-drop"] }));
    expect(body.errors).toBeDefined();
    expect(body.errors[0].message).toContain("Invalid service type");
  });

  it("accepts a dynamically added service type, then lists it", async () => {
    await db("service_types").insert({ key: "catering", label: "Catering" });

    const { body: regBody } = await gql(
      REGISTER,
      lead({ email: "catering@example.com", services: ["catering"] })
    );
    expect(regBody.errors).toBeUndefined();
    expect(regBody.data.register.services[0].key).toBe("catering");

    const { body: typesBody } = await gql(GET_SERVICE_TYPES);
    const keys = typesBody.data.serviceTypes.map((t: any) => t.key);
    expect(keys).toContain("catering");

    // Filtering works for the new service type too
    const { body: filterBody } = await gql(GET_LEADS, {
      serviceType: "catering",
    });
    expect(filterBody.data.leads.total).toBe(1);

    await db("service_types").where({ key: "catering" }).del();
  });

  it("returns the initial three service types", async () => {
    const { body } = await gql(GET_SERVICE_TYPES);
    expect(body.errors).toBeUndefined();
    expect(body.data.serviceTypes).toEqual(
      expect.arrayContaining([
        { key: "delivery", label: "Delivery" },
        { key: "payment", label: "Payment" },
        { key: "pick-up", label: "Pick-up" },
      ])
    );
  });
});

// ---------------------------------------------------------------------------
// E2E: Idempotency — duplicate prevention
// ---------------------------------------------------------------------------

describe("E2E: duplicate lead prevention", () => {
  it("prevents two registrations with the same email", async () => {
    const { body: first } = await gql(REGISTER, lead());
    expect(first.errors).toBeUndefined();

    const { body: second } = await gql(
      REGISTER,
      lead({ name: "Alice Clone", mobile: "0411111111" })
    );
    expect(second.errors).toBeDefined();
    expect(second.errors[0].message).toContain("already exists");
    expect(second.errors[0].extensions.code).toBe("CONFLICT");

    // Only one lead exists in the database
    const { body: list } = await gql(GET_LEADS);
    expect(list.data.leads.total).toBe(1);
  });

  it("treats email case-insensitively for uniqueness", async () => {
    await gql(REGISTER, lead({ email: "alice@example.com" }));
    const { body } = await gql(
      REGISTER,
      lead({ email: "ALICE@Example.COM", name: "Alice Upper" })
    );
    expect(body.errors).toBeDefined();
    expect(body.errors[0].message).toContain("already exists");
  });
});
