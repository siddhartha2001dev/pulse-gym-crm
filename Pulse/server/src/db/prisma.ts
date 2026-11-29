import { config } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "../generated/prisma/client.js";

config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

let prisma: PrismaClient | undefined;

export function getPrisma(): PrismaClient | undefined {
  if (!process.env.DATABASE_URL) {
    return undefined;
  }

  if (!prisma) {
    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
    prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter });

    if (process.env.NODE_ENV !== "production") {
      globalForPrisma.prisma = prisma;
    }
  }

  return prisma;
}

export async function disconnectPrisma(): Promise<void> {
  await prisma?.$disconnect();
}
