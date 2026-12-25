import { describe, expect, it } from "vitest";
import { isAcceptableNewPassword, MIN_PASSWORD_LENGTH } from "@/lib/access/password-policy";

describe("new password policy", () => {
  it("requires at least six characters", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(6);
    expect(isAcceptableNewPassword("")).toBe(false);
    expect(isAcceptableNewPassword("abcde")).toBe(false);
    expect(isAcceptableNewPassword("abcdef")).toBe(true);
  });

  it("rejects the retired password by exact match", () => {
    expect(isAcceptableNewPassword("12345678")).toBe(false);
    expect(isAcceptableNewPassword("12345679")).toBe(true);
    expect(isAcceptableNewPassword("123456789")).toBe(true);
  });
});
