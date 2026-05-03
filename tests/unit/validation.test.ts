import { registerInputSchema } from "../../src/validation/leadValidation";

function validInput(overrides: Record<string, unknown> = {}) {
  return {
    name: "Jane Doe",
    email: "jane@example.com",
    mobile: "0412345678",
    postcode: "2000",
    services: ["delivery"],
    ...overrides,
  };
}

describe("registerInputSchema", () => {
  it("accepts valid input", () => {
    const result = registerInputSchema.safeParse(validInput());
    expect(result.success).toBe(true);
  });

  it("trims and lowercases email", () => {
    const result = registerInputSchema.safeParse(
      validInput({ email: "  JANE@Example.COM  " })
    );
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("jane@example.com");
    }
  });

  describe("name validation", () => {
    it("rejects empty name", () => {
      expect(registerInputSchema.safeParse(validInput({ name: "" })).success).toBe(false);
    });

    it("rejects whitespace-only name", () => {
      expect(registerInputSchema.safeParse(validInput({ name: "   " })).success).toBe(false);
    });

    it("rejects name over 200 characters", () => {
      expect(
        registerInputSchema.safeParse(validInput({ name: "a".repeat(201) })).success
      ).toBe(false);
    });
  });

  describe("email validation", () => {
    it("rejects invalid email", () => {
      expect(registerInputSchema.safeParse(validInput({ email: "not-email" })).success).toBe(false);
    });

    it("rejects empty email", () => {
      expect(registerInputSchema.safeParse(validInput({ email: "" })).success).toBe(false);
    });
  });

  describe("mobile validation", () => {
    it("accepts Australian mobile starting with 04", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "0412345678" })).success).toBe(true);
    });

    it("accepts +61 format", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "+61412345678" })).success).toBe(true);
    });

    it("rejects short numbers", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "041234" })).success).toBe(false);
    });

    it("rejects non-numeric", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "abcdefghij" })).success).toBe(false);
    });
  });

  describe("postcode validation", () => {
    it("accepts 4-digit postcode", () => {
      expect(registerInputSchema.safeParse(validInput({ postcode: "2000" })).success).toBe(true);
    });

    it("rejects non-4-digit", () => {
      expect(registerInputSchema.safeParse(validInput({ postcode: "123" })).success).toBe(false);
      expect(registerInputSchema.safeParse(validInput({ postcode: "12345" })).success).toBe(false);
    });

    it("rejects alphabetic postcode", () => {
      expect(registerInputSchema.safeParse(validInput({ postcode: "abcd" })).success).toBe(false);
    });
  });

  describe("services validation", () => {
    it("rejects empty services array", () => {
      expect(registerInputSchema.safeParse(validInput({ services: [] })).success).toBe(false);
    });

    it("accepts multiple services", () => {
      const result = registerInputSchema.safeParse(
        validInput({ services: ["delivery", "pick-up", "payment"] })
      );
      expect(result.success).toBe(true);
    });
  });
});
