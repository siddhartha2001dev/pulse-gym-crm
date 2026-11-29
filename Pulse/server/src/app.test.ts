import request from "supertest";
import { describe, expect, it } from "vitest";
import type { PrismaClient } from "./generated/prisma/client.js";
import { createApp } from "./app.js";

const app = createApp(null);
const unavailableDatabase = {
  $queryRaw: async () => {
    throw new Error("database unavailable");
  },
} as unknown as PrismaClient;
const unavailableDatabaseApp = createApp(unavailableDatabase);

describe("health endpoint", () => {
  it("reports the API as healthy", async () => {
    const response = await request(app).get("/api/v1/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: {
        status: "ok",
        service: "pulse-api",
        database: "not_configured",
      },
    });
  });

  it("returns a consistent not-found error", async () => {
    const response = await request(app).get("/api/v1/missing");

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });

  it("returns a service-unavailable response when the database check fails", async () => {
    const response = await request(unavailableDatabaseApp).get("/api/v1/health");

    expect(response.status).toBe(503);
    expect(response.body.error).toEqual({
      code: "DATABASE_UNAVAILABLE",
      message: "The API is running but the database is unavailable.",
    });
  });
});

describe("authentication contract", () => {
  it("does not pretend auth is available without a database", async () => {
    const response = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "person@example.com", password: "password" });

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("DATABASE_UNAVAILABLE");
  });

  it("does not expose identity data without a configured database", async () => {
    const response = await request(app).get("/api/v1/auth/me");

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("DATABASE_UNAVAILABLE");
  });
});
