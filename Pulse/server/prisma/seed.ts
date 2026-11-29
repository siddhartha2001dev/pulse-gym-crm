import { config } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { hashPassword } from "../src/modules/User_module/auth/service.js";

config({ path: fileURLToPath(new URL("../../.env", import.meta.url)) });

if (process.env.NODE_ENV === "production") {
  throw new Error("The development seed refuses to run in production");
}

const connectionString = process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DIRECT_DATABASE_URL or DATABASE_URL must be set before seeding");
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

try {
  const organization = await prisma.organization.upsert({
    where: { id: "00000000-0000-4000-8000-000000000001" },
    update: { name: "PULSE Demo Gym" },
    create: {
      id: "00000000-0000-4000-8000-000000000001",
      name: "PULSE Demo Gym",
    },
  });

  const email = process.env.PULSE_SEED_EMAIL ?? "admin@pulse.local";
  const password = process.env.PULSE_SEED_PASSWORD ?? "pulse-local-password";
  const user = await prisma.user.upsert({
    where: { email },
    update: { firstName: "Alex", lastName: "Rivera", isActive: true },
    create: {
      email,
      passwordHash: await hashPassword(password),
      firstName: "Alex",
      lastName: "Rivera",
    },
  });
  const existingMembership = await prisma.membership.findFirst({
    where: { organizationId: organization.id, userId: user.id, role: "GYM_ADMIN" },
  });
  if (existingMembership) {
    await prisma.membership.update({
      where: { id: existingMembership.id },
      data: { status: "ACTIVE" },
    });
  } else {
    await prisma.membership.create({
      data: { organizationId: organization.id, userId: user.id, role: "GYM_ADMIN" },
    });
  }
  console.log(`Seeded PULSE demo gym. Login: ${email} / ${password}`);
} finally {
  await prisma.$disconnect();
}
