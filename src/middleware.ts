import { auth } from "@/lib/auth/server";

/**
 * Next.js 15 middleware. Neon Managed Better Auth needs this to exchange the
 * `neon_auth_session_verifier` returned by the Google OAuth redirect for a
 * session cookie, and to refresh the cached session.
 * Node.js runtime is required so `src/lib/dns-bootstrap.ts` can use `node:dns`.
 * `/login` and `/signup` are intentionally excluded so they stay public.
 */
export const runtime = "nodejs";

export default auth.middleware({ loginUrl: "/login" });

export const config = {
  matcher: ["/dashboard", "/dashboard/:path*"],
};
