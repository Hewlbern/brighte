import { ApolloServer } from "@apollo/server";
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
let leadService: LeadService;

beforeAll(async () => {
  db = await getTestDb();
  await runMigrations(db);
  leadService = new LeadService(db);
  server = createServer(leadService);
  await server.start();
});

afterAll(async () => {
  await server.stop();
  await destroyTestDb();
});

beforeEach(async () => {
  await cleanDatabase(db);
});

const REGISTER_MUTATION = `
  mutation Register($name: String!, $email: String!, $mobile: String!, $postcode: String!, $services: [String!]!) {
    register(name: $name, email: $email, mobile: $mobile, postcode: $postcode, services: $services) {
      id
      name
      email
      mobile
      postcode
      services { key }
      createdAt
      updatedAt
    }
  }
`;

const LEAD_QUERY = `
  query Lead($id: Int!) {
    lead(id: $id) {
      id
      name
      email
      mobile
      postcode
      services { key }
      createdAt
    }
  }
`;

const LEADS_QUERY = `
  query Leads($limit: Int, $offset: Int, $serviceType: String) {
    leads(limit: $limit, offset: $offset, serviceType: $serviceType) {
      items {
        id
        name
        email
        services { key }
        createdAt
      }
      total
      limit
      offset
    }
  }
`;

function validInput(overrides: Record<string, unknown> = {}) {
  return {
    name: "Jane Doe",
    email: "jane@example.com",
    mobile: "0412345678",
    postcode: "2000",
    services: ["delivery"],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

describe("register mutation", () => {
  it("creates a lead with valid input", async () => {
    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput(),
    });

    expect(res.body.kind).toBe("single");
    const data = (res.body as any).singleResult.data;
    expect(data.register.id).toBeDefined();
    expect(data.register.name).toBe("Jane Doe");
    expect(data.register.email).toBe("jane@example.com");
    expect(data.register.services).toEqual([{ key: "delivery" }]);
  });

  it("creates a lead with multiple services", async () => {
    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput({ services: ["delivery", "pick-up", "payment"] }),
    });

    const data = (res.body as any).singleResult.data;
    const serviceKeys = data.register.services
      .map((s: any) => s.key)
      .sort();
    expect(serviceKeys).toEqual(["delivery", "payment", "pick-up"]);
  });

  it("normalises email to lowercase", async () => {
    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput({ email: "JANE@Example.COM" }),
    });

    const data = (res.body as any).singleResult.data;
    expect(data.register.email).toBe("jane@example.com");
  });

  // --- Regression: required fields must not become optional ---
  // These tests catch TWO layers of regression:
  //   (a) Invalid values → Zod validation rejects them
  //   (b) Omitted fields → GraphQL schema's `!` non-null enforcement rejects them

  it("rejects empty name", async () => {
    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput({ name: "" }),
    });

    const errors = (res.body as any).singleResult.errors;
    expect(errors).toBeDefined();
    expect(errors.length).toBeGreaterThan(0);
  });

  it("rejects invalid email", async () => {
    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput({ email: "not-an-email" }),
    });

    const errors = (res.body as any).singleResult.errors;
    expect(errors).toBeDefined();
  });

  it("rejects invalid mobile number", async () => {
    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput({ mobile: "12345" }),
    });

    const errors = (res.body as any).singleResult.errors;
    expect(errors).toBeDefined();
  });

  it("rejects invalid postcode", async () => {
    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput({ postcode: "abc" }),
    });

    const errors = (res.body as any).singleResult.errors;
    expect(errors).toBeDefined();
  });

  it("rejects empty services array", async () => {
    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput({ services: [] }),
    });

    const errors = (res.body as any).singleResult.errors;
    expect(errors).toBeDefined();
  });

  // Schema-level: each required argument omitted individually.
  // If any field's `!` is removed from the schema, the corresponding test breaks.
  it.each([
    ["name", `mutation { register(email: "a@b.com", mobile: "0412345678", postcode: "2000", services: ["delivery"]) { id } }`],
    ["email", `mutation { register(name: "X", mobile: "0412345678", postcode: "2000", services: ["delivery"]) { id } }`],
    ["mobile", `mutation { register(name: "X", email: "a@b.com", postcode: "2000", services: ["delivery"]) { id } }`],
    ["postcode", `mutation { register(name: "X", email: "a@b.com", mobile: "0412345678", services: ["delivery"]) { id } }`],
    ["services", `mutation { register(name: "X", email: "a@b.com", mobile: "0412345678", postcode: "2000") { id } }`],
  ])("GraphQL schema rejects mutation when %s is omitted", async (_field, query) => {
    const res = await server.executeOperation({ query });
    const errors = (res.body as any).singleResult.errors;
    expect(errors).toBeDefined();
    expect(errors.length).toBeGreaterThan(0);
  });

  it("register response includes all required fields as non-null", async () => {
    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput(),
    });

    const data = (res.body as any).singleResult.data.register;
    expect(data.id).not.toBeNull();
    expect(data.name).not.toBeNull();
    expect(data.email).not.toBeNull();
    expect(data.mobile).not.toBeNull();
    expect(data.postcode).not.toBeNull();
    expect(data.services).not.toBeNull();
    expect(data.services.length).toBeGreaterThan(0);
    expect(data.createdAt).not.toBeNull();
    expect(data.updatedAt).not.toBeNull();
  });

  // --- Regression: new service type handling ---

  it("rejects an unknown service type", async () => {
    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput({ services: ["catering"] }),
    });

    const errors = (res.body as any).singleResult.errors;
    expect(errors).toBeDefined();
    expect(errors[0].message).toContain("Invalid service type");
  });

  it("accepts a newly added service type after insert", async () => {
    await db("service_types").insert({ key: "catering", label: "Catering" });

    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput({
        email: "catering@example.com",
        services: ["catering"],
      }),
    });

    const data = (res.body as any).singleResult.data;
    expect(data.register.services).toEqual([{ key: "catering" }]);

    await db("service_types").where({ key: "catering" }).del();
  });

  // --- Idempotency: duplicate email ---

  it("rejects duplicate email registration", async () => {
    await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput(),
    });

    const res = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput({ name: "Jane Duplicate" }),
    });

    const errors = (res.body as any).singleResult.errors;
    expect(errors).toBeDefined();
    expect(errors[0].message).toContain("already exists");
  });
});

// ---------------------------------------------------------------------------
// Single lead query
// ---------------------------------------------------------------------------

describe("lead query", () => {
  it("returns a lead by id with services", async () => {
    const createRes = await server.executeOperation({
      query: REGISTER_MUTATION,
      variables: validInput({ services: ["delivery", "payment"] }),
    });
    const id = (createRes.body as any).singleResult.data.register.id;

    const res = await server.executeOperation({
      query: LEAD_QUERY,
      variables: { id },
    });

    const data = (res.body as any).singleResult.data;
    expect(data.lead.id).toBe(id);
    expect(data.lead.name).toBe("Jane Doe");
    expect(data.lead.services.map((s: any) => s.key).sort()).toEqual([
      "delivery",
      "payment",
    ]);
  });

  it("returns null for non-existent lead", async () => {
    const res = await server.executeOperation({
      query: LEAD_QUERY,
      variables: { id: 999999 },
    });

    const data = (res.body as any).singleResult.data;
    expect(data.lead).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Leads list query — pagination, filtering, sorting
// ---------------------------------------------------------------------------

describe("leads query", () => {
  async function seedLeads(count: number) {
    for (let i = 0; i < count; i++) {
      const services = i % 2 === 0 ? ["delivery"] : ["pick-up"];
      await server.executeOperation({
        query: REGISTER_MUTATION,
        variables: validInput({
          name: `User ${i}`,
          email: `user${i}@example.com`,
          services,
        }),
      });
    }
  }

  it("returns paginated results with defaults", async () => {
    await seedLeads(5);

    const res = await server.executeOperation({
      query: LEADS_QUERY,
      variables: {},
    });

    const data = (res.body as any).singleResult.data;
    expect(data.leads.items).toHaveLength(5);
    expect(data.leads.total).toBe(5);
    expect(data.leads.limit).toBe(20);
    expect(data.leads.offset).toBe(0);
  });

  // --- Regression: pagination must work correctly ---

  it("respects limit and offset", async () => {
    await seedLeads(10);

    const res = await server.executeOperation({
      query: LEADS_QUERY,
      variables: { limit: 3, offset: 2 },
    });

    const data = (res.body as any).singleResult.data;
    expect(data.leads.items).toHaveLength(3);
    expect(data.leads.total).toBe(10);
    expect(data.leads.offset).toBe(2);
  });

  it("returns empty page when offset exceeds total", async () => {
    await seedLeads(3);

    const res = await server.executeOperation({
      query: LEADS_QUERY,
      variables: { limit: 10, offset: 100 },
    });

    const data = (res.body as any).singleResult.data;
    expect(data.leads.items).toHaveLength(0);
    expect(data.leads.total).toBe(3);
  });

  // --- Regression: sorting must be newest-first ---

  it("returns leads sorted by createdAt descending (newest first)", async () => {
    await seedLeads(5);

    const res = await server.executeOperation({
      query: LEADS_QUERY,
      variables: {},
    });

    const data = (res.body as any).singleResult.data;
    const timestamps: string[] = data.leads.items.map((l: any) => l.createdAt);

    for (let i = 1; i < timestamps.length; i++) {
      expect(timestamps[i - 1] >= timestamps[i]).toBe(true);
    }
  });

  it("maintains consistent sort order across paginated pages", async () => {
    await seedLeads(6);

    const page1 = await server.executeOperation({
      query: LEADS_QUERY,
      variables: { limit: 3, offset: 0 },
    });
    const page2 = await server.executeOperation({
      query: LEADS_QUERY,
      variables: { limit: 3, offset: 3 },
    });

    const allItems = [
      ...(page1.body as any).singleResult.data.leads.items,
      ...(page2.body as any).singleResult.data.leads.items,
    ];

    // No duplicate IDs across pages
    const ids = allItems.map((l: any) => l.id);
    expect(new Set(ids).size).toBe(6);

    // Timestamps are non-increasing across both pages combined
    const timestamps: string[] = allItems.map((l: any) => l.createdAt);
    for (let i = 1; i < timestamps.length; i++) {
      expect(timestamps[i - 1] >= timestamps[i]).toBe(true);
    }
  });

  // --- Regression: filtering by service type ---

  it("filters leads by service type", async () => {
    await seedLeads(6);

    const res = await server.executeOperation({
      query: LEADS_QUERY,
      variables: { serviceType: "delivery" },
    });

    const data = (res.body as any).singleResult.data;
    expect(data.leads.total).toBe(3);
    data.leads.items.forEach((lead: any) => {
      expect(lead.services.map((s: any) => s.key)).toContain("delivery");
    });
  });

  it("returns correct total when filtering with pagination", async () => {
    await seedLeads(10);

    const res = await server.executeOperation({
      query: LEADS_QUERY,
      variables: { limit: 2, offset: 0, serviceType: "delivery" },
    });

    const data = (res.body as any).singleResult.data;
    expect(data.leads.items).toHaveLength(2);
    expect(data.leads.total).toBe(5);
  });

  it("caps limit at maximum page size", async () => {
    await seedLeads(3);

    const res = await server.executeOperation({
      query: LEADS_QUERY,
      variables: { limit: 500 },
    });

    const data = (res.body as any).singleResult.data;
    expect(data.leads.limit).toBeLessThanOrEqual(100);
  });
});

// ---------------------------------------------------------------------------
// Service types query
// ---------------------------------------------------------------------------

describe("serviceTypes query", () => {
  it("returns all available service types", async () => {
    const res = await server.executeOperation({
      query: `query { serviceTypes { key label } }`,
    });

    const data = (res.body as any).singleResult.data;
    expect(data.serviceTypes).toEqual(
      expect.arrayContaining([
        { key: "delivery", label: "Delivery" },
        { key: "payment", label: "Payment" },
        { key: "pick-up", label: "Pick-up" },
      ])
    );
  });
});
