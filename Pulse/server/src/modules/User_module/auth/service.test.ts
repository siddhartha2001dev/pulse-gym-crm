import { describe, expect, it } from "vitest";
import { createAccessToken, hashPassword, verifyAccessToken, verifyPassword } from "../service.js";

describe("users service authentication", () => {
  it("hashes and verifies passwords", async () => {
    const password = "correct horse battery staple";
    const hash = await hashPassword(password);
    expect(hash).not.toContain(password);
    expect(await verifyPassword(password, hash)).toBe(true);
    expect(await verifyPassword("wrong password", hash)).toBe(false);
  });

  it("signs access tokens and rejects tampering", () => {
    const token = createAccessToken("user-123", "session-123");
    expect(verifyAccessToken(token)).toEqual({ userId: "user-123", sessionId: "session-123" });
    expect(verifyAccessToken(`${token}tampered`)).toBeNull();
  });
});
