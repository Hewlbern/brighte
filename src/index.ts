import { ApolloServer } from "@apollo/server";
import { startStandaloneServer } from "@apollo/server/standalone";
import { typeDefs } from "./schema/typeDefs";
import { buildMutationResolvers } from "./resolvers/mutations";
import {
  buildQueryResolvers,
  buildLeadFieldResolvers,
  buildLeadsPageFieldResolvers,
} from "./resolvers/queries";
import { LeadService } from "./services/leadService";
import { db } from "./db/connection";
import { config } from "./config";
import { logger } from "./logger";

export function createServer(leadService: LeadService) {
  const resolvers = {
    Query: buildQueryResolvers(leadService),
    Mutation: buildMutationResolvers(leadService),
    Lead: buildLeadFieldResolvers(leadService),
    LeadsPage: buildLeadsPageFieldResolvers(leadService),
  };

  return new ApolloServer({ typeDefs, resolvers });
}

async function main() {
  const leadService = new LeadService(db);
  const server = createServer(leadService);

  const { url } = await startStandaloneServer(server, {
    listen: { port: config.port },
  });

  logger.info(`Brighte Eats GraphQL API ready at ${url}`);
}

if (require.main === module) {
  main().catch((err) => {
    logger.error(err, "Failed to start server");
    process.exit(1);
  });
}
