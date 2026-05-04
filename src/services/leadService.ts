import type { Knex } from "knex";
import { logger } from "../logger";

export interface LeadRow {
  id: number;
  name: string;
  email: string;
  mobile: string;
  postcode: string;
  created_at: Date;
  updated_at: Date;
}

export interface LeadServiceRow {
  id: number;
  lead_id: number;
  service_type_key: string;
  created_at: Date;
}

export interface ServiceHistoryRow {
  id: number;
  lead_id: number;
  service_type_key: string;
  action: "added" | "removed";
  created_at: Date;
}

export interface PaginatedLeads {
  items: LeadRow[];
  total: number;
  limit: number;
  offset: number;
}

export interface CursorPage {
  items: LeadRow[];
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  totalCount: number;
}

export interface RegisterParams {
  name: string;
  email: string;
  mobile: string;
  postcode: string;
  services: string[];
}

export class LeadService {
  constructor(private readonly db: Knex) {}

  async register(params: RegisterParams): Promise<LeadRow> {
    const { name, email, mobile, postcode, services } = params;

    await this.validateServiceTypes(services);

    return this.db.transaction(async (trx) => {
      const [lead] = await trx("leads")
        .insert({ name, email, mobile, postcode })
        .returning("*");

      const serviceRows = services.map((key) => ({
        lead_id: lead.id,
        service_type_key: key,
      }));

      await trx("lead_services").insert(serviceRows);

      const historyRows = services.map((key) => ({
        lead_id: lead.id,
        service_type_key: key,
        action: "added" as const,
      }));
      await trx("lead_service_history").insert(historyRows);

      logger.info({ leadId: lead.id, email }, "Lead registered");
      return lead;
    });
  }

  async findById(id: number): Promise<LeadRow | null> {
    const lead = await this.db("leads").where({ id }).first();
    return lead ?? null;
  }

  async findLeads(params: {
    limit: number;
    offset: number;
    serviceType?: string;
  }): Promise<PaginatedLeads> {
    const { limit, offset, serviceType } = params;

    let query = this.db("leads");
    let countQuery = this.db("leads");

    if (serviceType) {
      const subquery = this.db("lead_services")
        .select("lead_id")
        .where("service_type_key", serviceType);

      query = query.whereIn("id", subquery);
      countQuery = countQuery.whereIn("id", subquery);
    }

    const [{ count }] = await countQuery.count("* as count");

    const items = await query
      .orderBy("created_at", "desc")
      .limit(limit)
      .offset(offset);

    return {
      items,
      total: Number(count),
      limit,
      offset,
    };
  }

  async findLeadsByCursor(params: {
    first: number;
    after?: { createdAt: string; id: number };
    before?: { createdAt: string; id: number };
    serviceType?: string;
  }): Promise<CursorPage> {
    const { first, after, before, serviceType } = params;

    let baseQuery = this.db("leads");
    let countQuery = this.db("leads");

    if (serviceType) {
      const sub = this.db("lead_services")
        .select("lead_id")
        .where("service_type_key", serviceType);
      baseQuery = baseQuery.whereIn("id", sub);
      countQuery = countQuery.whereIn("id", sub);
    }

    const [{ count }] = await countQuery.count("* as count");
    const totalCount = Number(count);

    if (after) {
      baseQuery = baseQuery.where(function () {
        this.where("created_at", "<", after.createdAt).orWhere(function () {
          this.where("created_at", "=", after.createdAt).andWhere(
            "id",
            "<",
            after.id
          );
        });
      });
    }

    if (before) {
      baseQuery = baseQuery.where(function () {
        this.where("created_at", ">", before.createdAt).orWhere(function () {
          this.where("created_at", "=", before.createdAt).andWhere(
            "id",
            ">",
            before.id
          );
        });
      });
    }

    const items = await baseQuery
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .limit(first + 1);

    const hasNextPage = items.length > first;
    if (hasNextPage) items.pop();

    const hasPreviousPage = after !== undefined;

    return { items, hasNextPage, hasPreviousPage, totalCount };
  }

  async getServicesForLead(leadId: number): Promise<LeadServiceRow[]> {
    return this.db("lead_services").where({ lead_id: leadId });
  }

  async getServicesForLeads(
    leadIds: number[]
  ): Promise<Map<number, LeadServiceRow[]>> {
    if (leadIds.length === 0) return new Map();

    const rows: LeadServiceRow[] = await this.db("lead_services").whereIn(
      "lead_id",
      leadIds
    );

    const map = new Map<number, LeadServiceRow[]>();
    for (const row of rows) {
      const existing = map.get(row.lead_id) ?? [];
      existing.push(row);
      map.set(row.lead_id, existing);
    }
    return map;
  }

  async updateServices(
    leadId: number,
    services: string[]
  ): Promise<LeadRow> {
    await this.validateServiceTypes(services);

    const lead = await this.findById(leadId);
    if (!lead) throw new UserInputError(`Lead ${leadId} not found`);

    return this.db.transaction(async (trx) => {
      const current: string[] = await trx("lead_services")
        .where({ lead_id: leadId })
        .pluck("service_type_key");

      const toAdd = services.filter((k) => !current.includes(k));
      const toRemove = current.filter((k) => !services.includes(k));

      if (toRemove.length > 0) {
        await trx("lead_services")
          .where({ lead_id: leadId })
          .whereIn("service_type_key", toRemove)
          .delete();
      }

      if (toAdd.length > 0) {
        await trx("lead_services").insert(
          toAdd.map((key) => ({ lead_id: leadId, service_type_key: key }))
        );
      }

      const historyRows = [
        ...toAdd.map((key) => ({
          lead_id: leadId,
          service_type_key: key,
          action: "added" as const,
        })),
        ...toRemove.map((key) => ({
          lead_id: leadId,
          service_type_key: key,
          action: "removed" as const,
        })),
      ];
      if (historyRows.length > 0) {
        await trx("lead_service_history").insert(historyRows);
        await trx("leads")
          .where({ id: leadId })
          .update({ updated_at: trx.fn.now() });
      }

      return (await trx("leads").where({ id: leadId }).first())!;
    });
  }

  async getServiceHistory(leadId: number): Promise<ServiceHistoryRow[]> {
    return this.db("lead_service_history")
      .where({ lead_id: leadId })
      .orderBy("created_at", "desc");
  }

  async getAllServiceTypes(): Promise<{ key: string; label: string }[]> {
    return this.db("service_types").orderBy("key");
  }

  private async validateServiceTypes(keys: string[]): Promise<void> {
    const valid = await this.db("service_types")
      .whereIn("key", keys)
      .pluck("key");

    const invalid = keys.filter((k) => !valid.includes(k));
    if (invalid.length > 0) {
      throw new UserInputError(
        `Invalid service type(s): ${invalid.join(", ")}`
      );
    }
  }
}

export class UserInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserInputError";
  }
}
