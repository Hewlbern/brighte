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
    register(name: $name, email: $email, mobile: $mobile, postcode: $postcode, services: $services) {
      id name services { key }
    }
  }
`;

const UPDATE_SERVICES = `
  mutation UpdateServices($leadId: Int!, $services: [String!]!) {
    updateServices(leadId: $leadId, services: $services) {
      id name services { key }
    }
  }
`;

const SERVICE_HISTORY = `
  query ServiceHistory($leadId: Int!) {
    serviceHistory(leadId: $leadId) {
      id serviceTypeKey action createdAt
    }
  }
`;

function exec(query: string, variables?: Record<string, unknown>) {
  return server.executeOperation({
    query,
    variables: variables ?? {},
  });
}

const validLead = {
  name: "Audit Lead",
  email: "audit@test.com",
  mobile: "0412345678",
  postcode: "2000",
  services: ["delivery", "pick-up"],
};

// ---------------------------------------------------------------------------
// Registration audit trail
// ---------------------------------------------------------------------------

describe("Audit trail on registration", () => {
  it("logs 'added' entries for every service when a lead registers", async () => {
    const regRes = await exec(REGISTER, validLead);
    const regBody = regRes.body as any;
    const leadId = regBody.singleResult.data.register.id;

    const histRes = await exec(SERVICE_HISTORY, { leadId });
    const histBody = histRes.body as any;
    const entries = histBody.singleResult.data.serviceHistory;

    expect(entries).toHaveLength(2);
    expect(entries.every((e: any) => e.action === "added")).toBe(true);
    const keys = entries.map((e: any) => e.serviceTypeKey).sort();
    expect(keys).toEqual(["delivery", "pick-up"]);
  });

  it("each history entry has a valid timestamp", async () => {
    const regRes = await exec(REGISTER, validLead);
    const regBody = regRes.body as any;
    const leadId = regBody.singleResult.data.register.id;

    const histRes = await exec(SERVICE_HISTORY, { leadId });
    const entries = (histRes.body as any).singleResult.data.serviceHistory;

    for (const entry of entries) {
      const d = new Date(entry.createdAt);
      expect(d.getTime()).not.toBeNaN();
      expect(d.getTime()).toBeLessThanOrEqual(Date.now());
    }
  });
});

// ---------------------------------------------------------------------------
// updateServices mutation + audit trail
// ---------------------------------------------------------------------------

describe("updateServices mutation", () => {
  it("adds a new service and logs it in the audit trail", async () => {
    const regRes = await exec(REGISTER, validLead);
    const leadId = (regRes.body as any).singleResult.data.register.id;

    const updateRes = await exec(UPDATE_SERVICES, {
      leadId,
      services: ["delivery", "pick-up", "payment"],
    });
    const updated = (updateRes.body as any).singleResult.data.updateServices;
    const serviceKeys = updated.services.map((s: any) => s.key).sort();
    expect(serviceKeys).toEqual(["delivery", "payment", "pick-up"]);

    const histRes = await exec(SERVICE_HISTORY, { leadId });
    const entries = (histRes.body as any).singleResult.data.serviceHistory;

    const addedPayment = entries.find(
      (e: any) => e.serviceTypeKey === "payment" && e.action === "added"
    );
    expect(addedPayment).toBeDefined();
  });

  it("removes a service and logs it as 'removed'", async () => {
    const regRes = await exec(REGISTER, validLead);
    const leadId = (regRes.body as any).singleResult.data.register.id;

    const updateRes = await exec(UPDATE_SERVICES, {
      leadId,
      services: ["delivery"],
    });
    const updated = (updateRes.body as any).singleResult.data.updateServices;
    expect(updated.services).toHaveLength(1);
    expect(updated.services[0].key).toBe("delivery");

    const histRes = await exec(SERVICE_HISTORY, { leadId });
    const entries = (histRes.body as any).singleResult.data.serviceHistory;

    const removed = entries.find(
      (e: any) => e.serviceTypeKey === "pick-up" && e.action === "removed"
    );
    expect(removed).toBeDefined();
  });

  it("simultaneous add and remove is tracked correctly", async () => {
    const regRes = await exec(REGISTER, validLead);
    const leadId = (regRes.body as any).singleResult.data.register.id;

    await exec(UPDATE_SERVICES, {
      leadId,
      services: ["payment"],
    });

    const histRes = await exec(SERVICE_HISTORY, { leadId });
    const entries = (histRes.body as any).singleResult.data.serviceHistory;

    expect(entries).toHaveLength(5);

    const fromRegistration = entries.filter(
      (e: any) => e.action === "added" && ["delivery", "pick-up"].includes(e.serviceTypeKey)
    );
    expect(fromRegistration).toHaveLength(2);

    const addedPayment = entries.filter(
      (e: any) => e.serviceTypeKey === "payment" && e.action === "added"
    );
    expect(addedPayment).toHaveLength(1);

    const removedDelivery = entries.filter(
      (e: any) => e.serviceTypeKey === "delivery" && e.action === "removed"
    );
    expect(removedDelivery).toHaveLength(1);

    const removedPickup = entries.filter(
      (e: any) => e.serviceTypeKey === "pick-up" && e.action === "removed"
    );
    expect(removedPickup).toHaveLength(1);
  });

  it("no-op update produces no history entries", async () => {
    const regRes = await exec(REGISTER, validLead);
    const leadId = (regRes.body as any).singleResult.data.register.id;

    await exec(UPDATE_SERVICES, {
      leadId,
      services: ["delivery", "pick-up"],
    });

    const histRes = await exec(SERVICE_HISTORY, { leadId });
    const entries = (histRes.body as any).singleResult.data.serviceHistory;

    expect(entries).toHaveLength(2);
  });

  it("rejects empty services list", async () => {
    const regRes = await exec(REGISTER, validLead);
    const leadId = (regRes.body as any).singleResult.data.register.id;

    const updateRes = await exec(UPDATE_SERVICES, {
      leadId,
      services: [],
    });
    const body = updateRes.body as any;
    expect(body.singleResult.errors).toBeDefined();
    expect(body.singleResult.errors[0].message).toContain(
      "At least one service"
    );
  });

  it("rejects invalid service types", async () => {
    const regRes = await exec(REGISTER, validLead);
    const leadId = (regRes.body as any).singleResult.data.register.id;

    const updateRes = await exec(UPDATE_SERVICES, {
      leadId,
      services: ["catering"],
    });
    const body = updateRes.body as any;
    expect(body.singleResult.errors).toBeDefined();
    expect(body.singleResult.errors[0].message).toContain("Invalid service");
  });

  it("rejects non-existent lead", async () => {
    const updateRes = await exec(UPDATE_SERVICES, {
      leadId: 999999,
      services: ["delivery"],
    });
    const body = updateRes.body as any;
    expect(body.singleResult.errors).toBeDefined();
    expect(body.singleResult.errors[0].message).toContain("not found");
  });

  it("history is ordered newest first", async () => {
    const regRes = await exec(REGISTER, validLead);
    const leadId = (regRes.body as any).singleResult.data.register.id;

    await exec(UPDATE_SERVICES, {
      leadId,
      services: ["delivery", "pick-up", "payment"],
    });

    const histRes = await exec(SERVICE_HISTORY, { leadId });
    const entries = (histRes.body as any).singleResult.data.serviceHistory;

    const timestamps = entries.map((e: any) => new Date(e.createdAt).getTime());
    for (let i = 0; i < timestamps.length - 1; i++) {
      expect(timestamps[i]).toBeGreaterThanOrEqual(timestamps[i + 1]);
    }
  });
});
