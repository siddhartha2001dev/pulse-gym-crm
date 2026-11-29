import { config } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { hashPassword } from "../src/modules/User_module/auth/service.js";

config({ path: fileURLToPath(new URL("../../.env", import.meta.url)) });

const connectionString = process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL;
const email = process.env.PLATFORM_ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.PLATFORM_ADMIN_PASSWORD;
const isBcryptHash = typeof password === "string" && /^\$2[aby]\$\d{2}\$/.test(password);

if (!connectionString) throw new Error("DIRECT_DATABASE_URL or DATABASE_URL must be set");
if (!email || !email.includes("@")) throw new Error("PLATFORM_ADMIN_EMAIL must be a valid email");
if (!password || (!isBcryptHash && password.length < 12))
  throw new Error(
    "PLATFORM_ADMIN_PASSWORD must be a bcrypt hash or a plaintext password of at least 12 characters",
  );

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

try {
  const passwordHash = isBcryptHash ? password : await hashPassword(password);
  const user = await prisma.user.upsert({
    where: { email },
    update: {
      passwordHash,
      firstName: "Pulse",
      lastName: "Admin",
      isActive: true,
    },
    create: {
      email,
      passwordHash,
      firstName: "Pulse",
      lastName: "Admin",
    },
  });
  await prisma.platformRoleGrant.upsert({
    where: { userId_role: { userId: user.id, role: "PLATFORM_ADMIN" } },
    update: {},
    create: { userId: user.id, role: "PLATFORM_ADMIN" },
  });
  console.log(`Provisioned Pulse Control admin: ${email}`);
} finally {
  await prisma.$disconnect();
}
