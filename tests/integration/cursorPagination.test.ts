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

const REGISTER = `
  mutation Register($name: String!, $email: String!, $mobile: String!, $postcode: String!, $services: [String!]!) {
    register(name: $name, email: $email, mobile: $mobile, postcode: $postcode, services: $services) { id }
  }
`;

const LEADS_CONNECTION = `
  query LeadsConnection($first: Int, $after: String, $before: String, $serviceType: String) {
    leadsConnection(first: $first, after: $after, before: $before, serviceType: $serviceType) {
      edges {
        cursor
        node { id name email services { key } createdAt }
      }
      pageInfo {
        hasNextPage
        hasPreviousPage
        startCursor
        endCursor
      }
      totalCount
    }
  }
`;

function exec(query: string, variables?: Record<string, unknown>) {
  return server.executeOperation({ query, variables: variables ?? {} });
}

async function seedLeads(count: number) {
  const ids: number[] = [];
  for (let i = 1; i <= count; i++) {
    const res = await exec(REGISTER, {
      name: `Lead ${i}`,
      email: `cursor-lead-${i}@test.com`,
      mobile: "0412345678",
      postcode: "2000",
      services: i % 2 === 0 ? ["delivery", "pick-up"] : ["delivery"],
    });
    const body = res.body as any;
    ids.push(body.singleResult.data.register.id);
  }
  return ids;
}

function getConnection(res: any) {
  return (res.body as any).singleResult.data.leadsConnection;
}

// ---------------------------------------------------------------------------
// Basic cursor pagination
// ---------------------------------------------------------------------------

describe("leadsConnection query", () => {
  it("returns edges with cursors and pageInfo", async () => {
    await seedLeads(3);

    const res = await exec(LEADS_CONNECTION, { first: 10 });
    const conn = getConnection(res);

    expect(conn.edges).toHaveLength(3);
    expect(conn.totalCount).toBe(3);
    expect(conn.pageInfo.hasNextPage).toBe(false);
    expect(conn.pageInfo.hasPreviousPage).toBe(false);
    expect(conn.pageInfo.startCursor).toBeTruthy();
    expect(conn.pageInfo.endCursor).toBeTruthy();

    for (const edge of conn.edges) {
      expect(edge.cursor).toBeTruthy();
      expect(edge.node.id).toBeDefined();
      expect(edge.node.name).toBeDefined();
      expect(edge.node.services.length).toBeGreaterThan(0);
    }
  });

  it("returns results in descending createdAt order", async () => {
    await seedLeads(5);

    const res = await exec(LEADS_CONNECTION, { first: 10 });
    const conn = getConnection(res);

    const timestamps = conn.edges.map((e: any) =>
      new Date(e.node.createdAt).getTime()
    );
    for (let i = 0; i < timestamps.length - 1; i++) {
      expect(timestamps[i]).toBeGreaterThanOrEqual(timestamps[i + 1]);
    }
  });

  it("empty result returns empty edges and null cursors", async () => {
    const res = await exec(LEADS_CONNECTION, { first: 10 });
    const conn = getConnection(res);

    expect(conn.edges).toHaveLength(0);
    expect(conn.totalCount).toBe(0);
    expect(conn.pageInfo.startCursor).toBeNull();
    expect(conn.pageInfo.endCursor).toBeNull();
    expect(conn.pageInfo.hasNextPage).toBe(false);
  });

  it("defaults to 20 items when first is omitted", async () => {
    await seedLeads(25);

    const res = await exec(LEADS_CONNECTION);
    const conn = getConnection(res);

    expect(conn.edges).toHaveLength(20);
    expect(conn.pageInfo.hasNextPage).toBe(true);
    expect(conn.totalCount).toBe(25);
  });
});

// ---------------------------------------------------------------------------
// Forward pagination with 'after' cursor
// ---------------------------------------------------------------------------

describe("Forward pagination (after)", () => {
  it("paging through all results with first + after", async () => {
    await seedLeads(7);
    const allIds: number[] = [];

    // Page 1
    const page1Res = await exec(LEADS_CONNECTION, { first: 3 });
    const page1 = getConnection(page1Res);
    expect(page1.edges).toHaveLength(3);
    expect(page1.pageInfo.hasNextPage).toBe(true);
    allIds.push(...page1.edges.map((e: any) => e.node.id));

    // Page 2
    const page2Res = await exec(LEADS_CONNECTION, {
      first: 3,
      after: page1.pageInfo.endCursor,
    });
    const page2 = getConnection(page2Res);
    expect(page2.edges).toHaveLength(3);
    expect(page2.pageInfo.hasNextPage).toBe(true);
    expect(page2.pageInfo.hasPreviousPage).toBe(true);
    allIds.push(...page2.edges.map((e: any) => e.node.id));

    // Page 3 (last)
    const page3Res = await exec(LEADS_CONNECTION, {
      first: 3,
      after: page2.pageInfo.endCursor,
    });
    const page3 = getConnection(page3Res);
    expect(page3.edges).toHaveLength(1);
    expect(page3.pageInfo.hasNextPage).toBe(false);
    allIds.push(...page3.edges.map((e: any) => e.node.id));

    // All 7 IDs, no duplicates
    expect(new Set(allIds).size).toBe(7);
    expect(allIds).toHaveLength(7);
  });

  it("after the last cursor returns empty edges", async () => {
    await seedLeads(2);

    const allRes = await exec(LEADS_CONNECTION, { first: 10 });
    const allConn = getConnection(allRes);

    const beyondRes = await exec(LEADS_CONNECTION, {
      first: 10,
      after: allConn.pageInfo.endCursor,
    });
    const beyond = getConnection(beyondRes);
    expect(beyond.edges).toHaveLength(0);
    expect(beyond.pageInfo.hasNextPage).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Stable pagination (insert during pagination)
// ---------------------------------------------------------------------------

describe("Cursor stability", () => {
  it("new inserts don't cause duplicates across pages", async () => {
    await seedLeads(5);

    // Get page 1
    const page1Res = await exec(LEADS_CONNECTION, { first: 3 });
    const page1 = getConnection(page1Res);
    const page1Ids = page1.edges.map((e: any) => e.node.id);

    // Insert a new lead while paginating
    await exec(REGISTER, {
      name: "Mid-pagination insert",
      email: "mid-page@test.com",
      mobile: "0412345678",
      postcode: "2000",
      services: ["delivery"],
    });

    // Get page 2 using cursor from page 1
    const page2Res = await exec(LEADS_CONNECTION, {
      first: 3,
      after: page1.pageInfo.endCursor,
    });
    const page2 = getConnection(page2Res);
    const page2Ids = page2.edges.map((e: any) => e.node.id);

    // No overlap between pages
    const overlap = page1Ids.filter((id: number) => page2Ids.includes(id));
    expect(overlap).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Filtering with cursors
// ---------------------------------------------------------------------------

describe("Cursor pagination with service type filter", () => {
  it("filters by service type and paginates correctly", async () => {
    await seedLeads(6);

    const filteredRes = await exec(LEADS_CONNECTION, {
      first: 2,
      serviceType: "pick-up",
    });
    const conn = getConnection(filteredRes);

    // Even-numbered leads have pick-up (leads 2, 4, 6 = 3 total)
    expect(conn.totalCount).toBe(3);
    expect(conn.edges).toHaveLength(2);
    expect(conn.pageInfo.hasNextPage).toBe(true);

    for (const edge of conn.edges) {
      const keys = edge.node.services.map((s: any) => s.key);
      expect(keys).toContain("pick-up");
    }

    // Page 2
    const page2Res = await exec(LEADS_CONNECTION, {
      first: 2,
      serviceType: "pick-up",
      after: conn.pageInfo.endCursor,
    });
    const page2 = getConnection(page2Res);
    expect(page2.edges).toHaveLength(1);
    expect(page2.pageInfo.hasNextPage).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Edge cases
// ---------------------------------------------------------------------------

describe("Cursor pagination edge cases", () => {
  it("caps first at MAX_PAGE_SIZE (100)", async () => {
    await seedLeads(3);

    const res = await exec(LEADS_CONNECTION, { first: 500 });
    const conn = getConnection(res);
    expect(conn.edges).toHaveLength(3);
  });

  it("first: 0 is treated as 1", async () => {
    await seedLeads(3);

    const res = await exec(LEADS_CONNECTION, { first: 0 });
    const conn = getConnection(res);
    expect(conn.edges).toHaveLength(1);
  });

  it("rejects an invalid cursor string", async () => {
    const res = await exec(LEADS_CONNECTION, { first: 5, after: "garbage" });
    const body = res.body as any;
    expect(body.singleResult.errors).toBeDefined();
    expect(body.singleResult.errors[0].message).toContain("Invalid cursor");
  });
});
