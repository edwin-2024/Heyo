import { PrismaClient } from "@prisma/client";

const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";

const createPrismaClient = () => {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString && process.env.NODE_ENV === "production" && !isBuildPhase) {
    console.error("[DB] Missing DATABASE_URL environment variable at runtime.");
  }

  return new PrismaClient(
    connectionString
      ? {
          datasources: {
            db: {
              url: connectionString,
            },
          },
        }
      : undefined
  );
};

const globalForPrisma = globalThis as unknown as {
  prisma: ReturnType<typeof createPrismaClient> | undefined;
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
