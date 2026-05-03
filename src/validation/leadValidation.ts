import { z } from "zod";

export const registerInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(200, "Name must be 200 characters or fewer"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Invalid email address"),
  mobile: z
    .string()
    .trim()
    .regex(
      /^(\+?61|0)[2-478]\d{8}$/,
      "Invalid Australian mobile/phone number"
    ),
  postcode: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "Postcode must be a 4-digit number"),
  services: z
    .array(z.string().trim().min(1))
    .min(1, "At least one service must be selected"),
});

export type RegisterInput = z.infer<typeof registerInputSchema>;
