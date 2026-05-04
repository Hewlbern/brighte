import { GraphQLError } from "graphql";
import type { LeadService } from "../services/leadService";
import { UserInputError } from "../services/leadService";
import { registerInputSchema } from "../validation/leadValidation";
import { logger } from "../logger";
import type { RateLimiter } from "../rateLimit";

export function buildMutationResolvers(
  leadService: LeadService,
  rateLimiter?: RateLimiter
) {
  return {
    updateServices: async (
      _: unknown,
      args: { leadId: number; services: string[] }
    ) => {
      if (args.services.length === 0) {
        throw new GraphQLError("At least one service is required", {
          extensions: { code: "BAD_USER_INPUT" },
        });
      }

      try {
        return await leadService.updateServices(args.leadId, args.services);
      } catch (err: unknown) {
        if (err instanceof UserInputError) {
          throw new GraphQLError(err.message, {
            extensions: { code: "BAD_USER_INPUT" },
          });
        }
        logger.error(err, "Unexpected error during service update");
        throw new GraphQLError("Internal server error", {
          extensions: { code: "INTERNAL_SERVER_ERROR" },
        });
      }
    },

    register: async (
      _: unknown,
      args: {
        name: string;
        email: string;
        mobile: string;
        postcode: string;
        services: string[];
      },
      context: { ip?: string }
    ) => {
      if (rateLimiter) {
        const key = context.ip ?? "unknown";
        const result = rateLimiter.consume(key);
        if (!result.allowed) {
          throw new GraphQLError(
            `Too many requests. Try again in ${Math.ceil(result.retryAfterMs / 1000)} seconds.`,
            { extensions: { code: "RATE_LIMITED", retryAfterMs: result.retryAfterMs } }
          );
        }
      }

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
