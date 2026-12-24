import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import middleware, { config, runtime } from "../../../middleware";
import { startGoogleOAuth } from "../social";

describe("Google OAuth middleware", () => {
  it("configures Node.js runtime and dashboard matcher", () => {
    assert.equal(runtime, "nodejs");
    assert.deepEqual(config.matcher, ["/dashboard", "/dashboard/:path*"]);
    assert.equal(typeof middleware, "function");
  });

  it("redirects unauthenticated /dashboard requests to /login", async () => {
    const req = new NextRequest("http://localhost:3000/dashboard");
    const res = await middleware(req);

    assert.ok(res, "Expected middleware to return a response");
    assert.equal(res.status, 307);
    const location = res.headers.get("location");
    assert.ok(location, "Expected redirect location header");
    const url = new URL(location);
    assert.equal(url.pathname, "/login");
  });

  it("exchanges neon_auth_session_verifier when session_challenge cookie is present", async () => {
    const originalFetch = globalThis.fetch;
    const upstreamCalls: Array<{ url: string; cookie: string }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const reqUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined)
      );
      upstreamCalls.push({
        url: reqUrl,
        cookie: headers.get("cookie") ?? "",
      });

      const expiresAt = new Date(Date.now() + 60_000).toISOString();
      return new Response(
        JSON.stringify({
          session: {
            id: "sess-1",
            userId: "user-1",
            expiresAt,
            createdAt: expiresAt,
            updatedAt: expiresAt,
          },
          user: {
            id: "user-1",
            email: "operator@example.com",
            createdAt: expiresAt,
            updatedAt: expiresAt,
          },
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            "set-cookie":
              "__Secure-neon-auth.session_token=tok-123; Path=/; HttpOnly; Secure; SameSite=Lax",
          },
        }
      );
    }) as typeof fetch;

    try {
      const req = new NextRequest(
        "http://localhost:3000/dashboard?neon_auth_session_verifier=verifier-abc",
        {
          headers: {
            cookie: "__Secure-neon-auth.session_challenge=challenge-xyz",
          },
        }
      );
      const res = await middleware(req);

      assert.ok(res, "Expected middleware to return a response");
      const exchangeCall = upstreamCalls.find(
        (c) =>
          c.url.includes("/get-session") &&
          c.url.includes("neon_auth_session_verifier=verifier-abc")
      );
      assert.ok(
        exchangeCall,
        `Expected upstream get-session call with verifier, got ${JSON.stringify(upstreamCalls)}`
      );
      assert.ok(
        exchangeCall.cookie.includes("__Secure-neon-auth.session_challenge=challenge-xyz"),
        "Expected session_challenge cookie forwarded to upstream"
      );
      assert.equal(res.status, 307);
      const location = res.headers.get("location");
      assert.ok(location, "Expected redirect location after verifier exchange");
      const redirectUrl = new URL(location);
      assert.equal(redirectUrl.pathname, "/dashboard");
      assert.equal(redirectUrl.searchParams.has("neon_auth_session_verifier"), false);

      const setCookies = res.headers.getSetCookie();
      assert.ok(
        setCookies.some((c) => c.includes("__Secure-neon-auth.session_token=tok-123")),
        "Expected session_token cookie set on redirect response"
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("startGoogleOAuth", () => {
  it("returns ok: true when signIn.social succeeds with a redirect URL", async () => {
    let received: { provider: string; callbackURL: string } | null = null;
    const result = await startGoogleOAuth(
      "/dashboard",
      "Fallback error",
      async (opts) => {
        received = opts;
        return {
          data: {
            url: "https://accounts.google.com/o/oauth2/v2/auth",
            redirect: true,
          },
          error: null,
        };
      }
    );

    assert.deepEqual(received, { provider: "google", callbackURL: "/dashboard" });
    assert.deepEqual(result, { ok: true });
  });

  it("returns ok: true when signIn.social resolves with a safe relative redirect URL", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Fallback error",
      async () => ({
        data: { url: "/dashboard", redirect: true },
        error: null,
      })
    );

    assert.deepEqual(result, { ok: true });
  });

  it("returns ok: false when signIn.social resolves with an unsafe or invalid redirect URL", async () => {
    for (const url of [
      "javascript:alert(1)",
      "java\tscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "//evil.example/oauth",
      "/\\evil.example/oauth",
      "not-a-url",
    ]) {
      const result = await startGoogleOAuth(
        "/dashboard",
        "Failed to initiate Google sign in.",
        async () => ({
          data: { url, redirect: true },
          error: null,
        })
      );

      assert.deepEqual(result, {
        ok: false,
        error: "Failed to initiate Google sign in.",
      });
    }
  });

  it("surfaces error message when signIn.social resolves with { error } (throw: false)", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Fallback error",
      async () => ({
        error: { message: "OAuth provider unavailable" },
      })
    );

    assert.deepEqual(result, {
      ok: false,
      error: "OAuth provider unavailable",
    });
  });

  it("uses fallback message when signIn.social resolves with empty error", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Failed to initiate Google sign up.",
      async () => ({
        error: {},
      })
    );

    assert.deepEqual(result, {
      ok: false,
      error: "Failed to initiate Google sign up.",
    });
  });

  it("uses fallback message when signIn.social resolves with whitespace-only error", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Failed to initiate Google sign in.",
      async () => ({
        error: { message: "   \t\n  " },
      })
    );

    assert.deepEqual(result, {
      ok: false,
      error: "Failed to initiate Google sign in.",
    });
  });

  it("returns ok: false when signIn.social resolves with data: null and no error", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Failed to initiate Google sign in.",
      async () => ({
        data: null,
        error: null,
      })
    );

    assert.deepEqual(result, {
      ok: false,
      error: "Failed to initiate Google sign in.",
    });
  });

  it("returns ok: false when signIn.social resolves with redirect: false and no URL", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Failed to initiate Google sign in.",
      async () => ({
        data: { redirect: false },
        error: null,
      })
    );

    assert.deepEqual(result, {
      ok: false,
      error: "Failed to initiate Google sign in.",
    });
  });

  it("returns ok: false when signIn.social resolves with a whitespace-only URL", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Failed to initiate Google sign in.",
      async () => ({
        data: { url: "   ", redirect: true },
        error: null,
      })
    );

    assert.deepEqual(result, {
      ok: false,
      error: "Failed to initiate Google sign in.",
    });
  });

  it("returns ok: true for popup-style response with URL and redirect: false", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Failed to initiate Google sign in.",
      async () => ({
        data: { url: "https://accounts.google.com/o/oauth2/v2/auth", redirect: false },
        error: null,
      })
    );

    assert.deepEqual(result, { ok: true });
  });

  it("surfaces thrown Error messages", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Fallback error",
      async () => {
        throw new Error("Network failure");
      }
    );

    assert.deepEqual(result, {
      ok: false,
      error: "Network failure",
    });
  });

  it("uses fallback message when thrown Error has an empty message", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Failed to initiate Google sign in.",
      async () => {
        throw new Error("");
      }
    );

    assert.deepEqual(result, {
      ok: false,
      error: "Failed to initiate Google sign in.",
    });
  });

  it("uses fallback message when thrown Error has a whitespace-only message", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Failed to initiate Google sign in.",
      async () => {
        throw new Error("   ");
      }
    );

    assert.deepEqual(result, {
      ok: false,
      error: "Failed to initiate Google sign in.",
    });
  });

  it("uses fallback message for non-Error throws", async () => {
    const result = await startGoogleOAuth(
      "/dashboard",
      "Failed to initiate Google sign in.",
      async () => {
        throw "unexpected";
      }
    );

    assert.deepEqual(result, {
      ok: false,
      error: "Failed to initiate Google sign in.",
    });
  });
});
