import { app } from "./app.js";
import { disconnectPrisma } from "./db/prisma.js";
import {
  disconnectRedisClient,
  initializeRedisClient,
} from "./infrastructure/redis/redis.client.js";

const port = Number.parseInt(process.env.PORT ?? "4000", 10);

if (!Number.isInteger(port) || port <= 0) {
  throw new Error("PORT must be a positive integer");
}

void initializeRedisClient();

const server = app.listen(port, () => {
  console.log(`PULSE API listening on port ${port}`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received, shutting down`);
  server.close(async () => {
    await Promise.allSettled([disconnectRedisClient(), disconnectPrisma()]);
    process.exit(0);
  });
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
