import { auth } from "@/lib/auth/server";
import { LandingClient } from "@/components/landing/LandingClient";

export const dynamic = "force-dynamic";

type SessionLookup = {
  data?: { user?: { id?: string | null; emailVerified?: boolean | null } | null } | null;
  user?: { id?: string | null; emailVerified?: boolean | null } | null;
} | null;

export default async function LandingPage() {
  let initialHasSession = false;

  try {
    const sessionResult = (await auth.getSession()) as SessionLookup;
    const user = sessionResult?.data?.user ?? sessionResult?.user ?? null;
    initialHasSession = Boolean(user?.id && user?.emailVerified);
  } catch {
    initialHasSession = false;
  }

  return <LandingClient initialHasSession={initialHasSession} />;
}
