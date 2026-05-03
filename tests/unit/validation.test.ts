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

  it("returns all errors when multiple fields are invalid", () => {
    const result = registerInputSchema.safeParse({
      name: "",
      email: "bad",
      mobile: "1",
      postcode: "x",
      services: [],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.length).toBeGreaterThanOrEqual(5);
    }
  });

  describe("name validation", () => {
    it("rejects empty name", () => {
      expect(registerInputSchema.safeParse(validInput({ name: "" })).success).toBe(false);
    });

    it("rejects whitespace-only name", () => {
      expect(registerInputSchema.safeParse(validInput({ name: "   " })).success).toBe(false);
    });

    it("trims leading/trailing whitespace", () => {
      const result = registerInputSchema.safeParse(validInput({ name: "  Jane Doe  " }));
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.name).toBe("Jane Doe");
    });

    it("accepts name at exactly 200 characters", () => {
      expect(
        registerInputSchema.safeParse(validInput({ name: "a".repeat(200) })).success
      ).toBe(true);
    });

    it("rejects name over 200 characters", () => {
      expect(
        registerInputSchema.safeParse(validInput({ name: "a".repeat(201) })).success
      ).toBe(false);
    });

    it("accepts names with unicode characters", () => {
      expect(registerInputSchema.safeParse(validInput({ name: "José García" })).success).toBe(true);
    });

    it("accepts names with hyphens and apostrophes", () => {
      expect(registerInputSchema.safeParse(validInput({ name: "Mary-Jane O'Brien" })).success).toBe(true);
    });
  });

  describe("email validation", () => {
    it("rejects invalid email", () => {
      expect(registerInputSchema.safeParse(validInput({ email: "not-email" })).success).toBe(false);
    });

    it("rejects empty email", () => {
      expect(registerInputSchema.safeParse(validInput({ email: "" })).success).toBe(false);
    });

    it("trims and lowercases email", () => {
      const result = registerInputSchema.safeParse(
        validInput({ email: "  JANE@Example.COM  " })
      );
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.email).toBe("jane@example.com");
    });

    it("rejects email missing domain", () => {
      expect(registerInputSchema.safeParse(validInput({ email: "jane@" })).success).toBe(false);
    });

    it("rejects email missing local part", () => {
      expect(registerInputSchema.safeParse(validInput({ email: "@example.com" })).success).toBe(false);
    });

    it("accepts email with subdomain", () => {
      expect(registerInputSchema.safeParse(validInput({ email: "jane@mail.example.com" })).success).toBe(true);
    });

    it("accepts email with plus addressing", () => {
      expect(registerInputSchema.safeParse(validInput({ email: "jane+test@example.com" })).success).toBe(true);
    });
  });

  describe("mobile validation", () => {
    it("accepts Australian mobile starting with 04", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "0412345678" })).success).toBe(true);
    });

    it("accepts +61 format", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "+61412345678" })).success).toBe(true);
    });

    it("accepts landline starting with 02", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "0212345678" })).success).toBe(true);
    });

    it("accepts landline starting with 03", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "0312345678" })).success).toBe(true);
    });

    it("accepts landline starting with 07", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "0712345678" })).success).toBe(true);
    });

    it("accepts landline starting with 08", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "0812345678" })).success).toBe(true);
    });

    it("rejects short numbers", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "041234" })).success).toBe(false);
    });

    it("rejects numbers that are too long", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "04123456789" })).success).toBe(false);
    });

    it("rejects non-numeric", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "abcdefghij" })).success).toBe(false);
    });

    it("rejects empty mobile", () => {
      expect(registerInputSchema.safeParse(validInput({ mobile: "" })).success).toBe(false);
    });

    it("trims whitespace from mobile", () => {
      const result = registerInputSchema.safeParse(validInput({ mobile: "  0412345678  " }));
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.mobile).toBe("0412345678");
    });
  });

  describe("postcode validation", () => {
    it("accepts 4-digit postcode", () => {
      expect(registerInputSchema.safeParse(validInput({ postcode: "2000" })).success).toBe(true);
    });

    it("accepts boundary postcodes", () => {
      expect(registerInputSchema.safeParse(validInput({ postcode: "0000" })).success).toBe(true);
      expect(registerInputSchema.safeParse(validInput({ postcode: "9999" })).success).toBe(true);
    });

    it("rejects 3-digit postcode", () => {
      expect(registerInputSchema.safeParse(validInput({ postcode: "123" })).success).toBe(false);
    });

    it("rejects 5-digit postcode", () => {
      expect(registerInputSchema.safeParse(validInput({ postcode: "12345" })).success).toBe(false);
    });

    it("rejects alphabetic postcode", () => {
      expect(registerInputSchema.safeParse(validInput({ postcode: "abcd" })).success).toBe(false);
    });

    it("rejects empty postcode", () => {
      expect(registerInputSchema.safeParse(validInput({ postcode: "" })).success).toBe(false);
    });

    it("trims whitespace from postcode", () => {
      const result = registerInputSchema.safeParse(validInput({ postcode: " 2000 " }));
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.postcode).toBe("2000");
    });
  });

  describe("services validation", () => {
    it("rejects empty services array", () => {
      expect(registerInputSchema.safeParse(validInput({ services: [] })).success).toBe(false);
    });

    it("accepts a single service", () => {
      expect(registerInputSchema.safeParse(validInput({ services: ["delivery"] })).success).toBe(true);
    });

    it("accepts multiple services", () => {
      const result = registerInputSchema.safeParse(
        validInput({ services: ["delivery", "pick-up", "payment"] })
      );
      expect(result.success).toBe(true);
    });

    it("rejects services containing blank strings", () => {
      expect(registerInputSchema.safeParse(validInput({ services: [""] })).success).toBe(false);
      expect(registerInputSchema.safeParse(validInput({ services: ["delivery", ""] })).success).toBe(false);
    });

    it("rejects services containing whitespace-only strings", () => {
      expect(registerInputSchema.safeParse(validInput({ services: ["  "] })).success).toBe(false);
    });

    it("trims service type strings", () => {
      const result = registerInputSchema.safeParse(validInput({ services: [" delivery "] }));
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.services[0]).toBe("delivery");
    });
  });
});
