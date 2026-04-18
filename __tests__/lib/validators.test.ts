import { describe, it, expect } from "vitest";
import { loginSchema, registerSchema } from "@/lib/validators";

describe("loginSchema", () => {
  it("rejects passwords shorter than 12 characters", () => {
    const result = loginSchema.safeParse({
      email: "test@example.com",
      password: "short",
    });
    expect(result.success).toBe(false);
  });

  it("accepts valid credentials", () => {
    const result = loginSchema.safeParse({
      email: "test@example.com",
      password: "securepassword123",
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid email", () => {
    const result = loginSchema.safeParse({
      email: "not-an-email",
      password: "securepassword123",
    });
    expect(result.success).toBe(false);
  });
});

describe("registerSchema", () => {
  it("requires name and familyName", () => {
    const result = registerSchema.safeParse({
      email: "test@example.com",
      password: "securepassword123",
    });
    expect(result.success).toBe(false);
  });

  it("accepts valid registration data", () => {
    const result = registerSchema.safeParse({
      email: "test@example.com",
      password: "securepassword123",
      name: "Max",
      familyName: "Mustermann Familie",
    });
    expect(result.success).toBe(true);
  });
});
