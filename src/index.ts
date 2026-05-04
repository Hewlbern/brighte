import { ApolloServer } from "@apollo/server";
import { startStandaloneServer } from "@apollo/server/standalone";
import { typeDefs } from "./schema/typeDefs";
import { buildMutationResolvers } from "./resolvers/mutations";
import {
  buildQueryResolvers,
  buildLeadFieldResolvers,
  buildLeadsPageFieldResolvers,
  buildLeadsConnectionFieldResolvers,
} from "./resolvers/queries";
import { LeadService } from "./services/leadService";
import { RateLimiter } from "./rateLimit";
import { db } from "./db/connection";
import { config } from "./config";
import { logger } from "./logger";

export function createServer(
  leadService: LeadService,
  rateLimiter?: RateLimiter
) {
  const resolvers = {
    Query: buildQueryResolvers(leadService),
    Mutation: buildMutationResolvers(leadService, rateLimiter),
    Lead: buildLeadFieldResolvers(leadService),
    LeadsPage: buildLeadsPageFieldResolvers(leadService),
    LeadsConnection: buildLeadsConnectionFieldResolvers(leadService),
  };

  return new ApolloServer({ typeDefs, resolvers });
}

async function main() {
  const leadService = new LeadService(db);
  const rateLimiter = new RateLimiter({
    windowMs: 60_000,
    maxRequests: 10,
  });
  const server = createServer(leadService, rateLimiter);

  const { url } = await startStandaloneServer(server, {
    listen: { port: config.port },
    context: async ({ req }) => ({
      ip: req.headers["x-forwarded-for"]?.toString().split(",")[0]?.trim()
        ?? req.socket.remoteAddress
        ?? "unknown",
    }),
  });

  logger.info(`Brighte Eats GraphQL API ready at ${url}`);
}

if (require.main === module) {
  main().catch((err) => {
    logger.error(err, "Failed to start server");
    process.exit(1);
  });
}
