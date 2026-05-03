import { GraphQLError } from "graphql";
import type { LeadService, LeadRow } from "../services/leadService";

const MAX_PAGE_SIZE = 100;

export function buildQueryResolvers(leadService: LeadService) {
  return {
    lead: async (_: unknown, args: { id: number }) => {
      return leadService.findById(args.id);
    },

    leads: async (
      _: unknown,
      args: { limit?: number; offset?: number; serviceType?: string }
    ) => {
      const limit = Math.min(Math.max(args.limit ?? 20, 1), MAX_PAGE_SIZE);
      const offset = Math.max(args.offset ?? 0, 0);

      if (args.serviceType !== undefined && args.serviceType.trim() === "") {
        throw new GraphQLError("serviceType filter cannot be empty", {
          extensions: { code: "BAD_USER_INPUT" },
        });
      }

      return leadService.findLeads({
        limit,
        offset,
        serviceType: args.serviceType ?? undefined,
      });
    },

    serviceTypes: async () => {
      return leadService.getAllServiceTypes();
    },
  };
}

export function buildLeadFieldResolvers(leadService: LeadService) {
  return {
    services: async (parent: LeadRow) => {
      const rows = await leadService.getServicesForLead(parent.id);
      return rows.map((r) => ({
        key: r.service_type_key,
        createdAt: r.created_at.toISOString(),
      }));
    },
    createdAt: (parent: LeadRow) => parent.created_at.toISOString(),
    updatedAt: (parent: LeadRow) => parent.updated_at.toISOString(),
  };
}

export function buildLeadsPageFieldResolvers(leadService: LeadService) {
  return {
    items: async (parent: { items: LeadRow[] }) => {
      if (parent.items.length === 0) return [];

      const ids = parent.items.map((l) => l.id);
      const servicesMap = await leadService.getServicesForLeads(ids);

      return parent.items.map((lead) => ({
        ...lead,
        createdAt: lead.created_at.toISOString(),
        updatedAt: lead.updated_at.toISOString(),
        services: (servicesMap.get(lead.id) ?? []).map((s) => ({
          key: s.service_type_key,
          createdAt: s.created_at.toISOString(),
        })),
      }));
    },
  };
}
