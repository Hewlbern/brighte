import { GraphQLError } from "graphql";
import type { LeadService } from "../services/leadService";
import { UserInputError } from "../services/leadService";
import { registerInputSchema } from "../validation/leadValidation";
import { logger } from "../logger";

export function buildMutationResolvers(leadService: LeadService) {
  return {
    register: async (
      _: unknown,
      args: {
        name: string;
        email: string;
        mobile: string;
        postcode: string;
        services: string[];
      }
    ) => {
      const parsed = registerInputSchema.safeParse(args);
      if (!parsed.success) {
        const messages = parsed.error.issues.map((i) => i.message).join("; ");
        throw new GraphQLError(messages, {
          extensions: { code: "BAD_USER_INPUT" },
        });
      }

      try {
        const lead = await leadService.register(parsed.data);
        return lead;
      } catch (err: unknown) {
        if (err instanceof UserInputError) {
          throw new GraphQLError(err.message, {
            extensions: { code: "BAD_USER_INPUT" },
          });
        }

        if (
          err instanceof Error &&
          err.message.includes("duplicate key value")
        ) {
          throw new GraphQLError(
            "A lead with this email already exists",
            { extensions: { code: "CONFLICT" } }
          );
        }

        logger.error(err, "Unexpected error during registration");
        throw new GraphQLError("Internal server error", {
          extensions: { code: "INTERNAL_SERVER_ERROR" },
        });
      }
    },
  };
}
