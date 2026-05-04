import { GraphQLError } from "graphql";
import type { LeadService, LeadRow } from "../services/leadService";
import { encodeCursor, decodeCursor } from "../cursor";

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

    leadsConnection: async (
      _: unknown,
      args: {
        first?: number;
        after?: string;
        before?: string;
        serviceType?: string;
      }
    ) => {
      const first = Math.min(Math.max(args.first ?? 20, 1), MAX_PAGE_SIZE);

      let after: { createdAt: string; id: number } | undefined;
      let before: { createdAt: string; id: number } | undefined;

      try {
        if (args.after) after = decodeCursor(args.after);
        if (args.before) before = decodeCursor(args.before);
      } catch {
        throw new GraphQLError("Invalid cursor", {
          extensions: { code: "BAD_USER_INPUT" },
        });
      }

      if (args.serviceType !== undefined && args.serviceType.trim() === "") {
        throw new GraphQLError("serviceType filter cannot be empty", {
          extensions: { code: "BAD_USER_INPUT" },
        });
      }

      const page = await leadService.findLeadsByCursor({
        first,
        after,
        before,
        serviceType: args.serviceType ?? undefined,
      });

      return {
        _items: page.items,
        pageInfo: {
          hasNextPage: page.hasNextPage,
          hasPreviousPage: page.hasPreviousPage,
          startCursor:
            page.items.length > 0
              ? encodeCursor({
                  createdAt: page.items[0].created_at.toISOString(),
                  id: page.items[0].id,
                })
              : null,
          endCursor:
            page.items.length > 0
              ? encodeCursor({
                  createdAt:
                    page.items[page.items.length - 1].created_at.toISOString(),
                  id: page.items[page.items.length - 1].id,
                })
              : null,
        },
        totalCount: page.totalCount,
      };
    },

    serviceTypes: async () => {
      return leadService.getAllServiceTypes();
    },

    serviceHistory: async (_: unknown, args: { leadId: number }) => {
      const rows = await leadService.getServiceHistory(args.leadId);
      return rows.map((r) => ({
        id: r.id,
        serviceTypeKey: r.service_type_key,
        action: r.action,
        createdAt: r.created_at.toISOString(),
      }));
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

export function buildLeadsConnectionFieldResolvers(leadService: LeadService) {
  return {
    edges: async (parent: { _items: LeadRow[] }) => {
      if (parent._items.length === 0) return [];

      const ids = parent._items.map((l) => l.id);
      const servicesMap = await leadService.getServicesForLeads(ids);

      return parent._items.map((lead) => ({
        cursor: encodeCursor({
          createdAt: lead.created_at.toISOString(),
          id: lead.id,
        }),
        node: {
          ...lead,
          createdAt: lead.created_at.toISOString(),
          updatedAt: lead.updated_at.toISOString(),
          services: (servicesMap.get(lead.id) ?? []).map((s) => ({
            key: s.service_type_key,
            createdAt: s.created_at.toISOString(),
          })),
        },
      }));
    },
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
