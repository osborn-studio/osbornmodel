import { describe, expect, it } from "vitest";
import { redact, genericMessage, GENERIC_ERROR_MESSAGES } from "@/lib/access/error-diagnostics";

describe("redact() strips sensitive material for server logs", () => {
  it("token=/secret=/password= key-values", () => {
    const r = redact("duplicate key; token=eyJsecretABC123 secret=hunter2 password=p@ss");
    expect(r).not.toContain("eyJsecretABC123");
    expect(r).not.toContain("hunter2");
    expect(r).not.toContain("p@ss");
    expect(r).toContain("[redacted]");
  });
  it("bare JWT-like tokens", () => {
    const r = redact("bearer eyJhbGciOiJI.eyJzdWIiOiIx.abcdef123456");
    expect(r).not.toContain("eyJhbGciOiJI");
    expect(r).toContain("[redacted-token]");
  });
  it("emails and DB connection strings", () => {
    const r = redact("failed for alice@example.com at postgresql://user:pw@host:5432/db");
    expect(r).not.toContain("alice@example.com");
    expect(r).not.toContain("postgresql://user:pw@host");
    expect(r).toContain("[redacted-email]");
    expect(r).toContain("[redacted-uri]");
  });
  it("user UUIDs", () => {
    const r = redact("subject 123e4567-e89b-12d3-a456-426614174000 denied");
    expect(r).not.toContain("123e4567-e89b-12d3-a456-426614174000");
    expect(r).toContain("[redacted-id]");
  });
  it("handles Error objects and non-strings", () => {
    expect(() => redact(new Error("token=eyJsecretABC123"))).not.toThrow();
    expect(redact(new Error("token=eyJsecretABC123"))).not.toContain("eyJsecretABC123");
    expect(redact(null)).toBe("");
  });
});

describe("genericMessage() never returns raw text", () => {
  it("known codes map to fixed non-sensitive strings", () => {
    expect(genericMessage("MUTATION_FAILED")).toBe(GENERIC_ERROR_MESSAGES.MUTATION_FAILED);
    expect(genericMessage("ORPHANED_UNAUDITED_MUTATION")).toBe("内部错误");
  });
  it("unknown code → 内部错误", () => {
    expect(genericMessage("SOMETHING_NEW")).toBe("内部错误");
  });
});
