import "@/lib/dns-bootstrap";
import { createNeonAuth } from "@neondatabase/auth/next/server";

const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";
const isProdRuntime = process.env.NODE_ENV === "production" && !isBuildPhase;

const baseUrl = process.env.NEON_AUTH_BASE_URL;
const cookieSecret = process.env.NEON_AUTH_COOKIE_SECRET;

if (isProdRuntime && !cookieSecret) {
  throw new Error(
    "Missing required environment variable NEON_AUTH_COOKIE_SECRET in production."
  );
}

if (isProdRuntime && !baseUrl) {
  throw new Error(
    "Missing required environment variable NEON_AUTH_BASE_URL in production."
  );
}

export const auth = createNeonAuth({
  baseUrl:
    baseUrl ||
    "https://ep-plain-credit-b3j9er2k.neonauth.c-4.ap-southeast-1.aws.neon.tech/neondb/auth",
  cookies: {
    secret:
      cookieSecret || "dev-only-neon-auth-cookie-secret-do-not-use-in-prod",
    sessionDataTtl: 300,
  },
});
