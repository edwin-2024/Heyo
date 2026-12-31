import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import middleware, { config, runtime } from "../../../middleware";
import { startGoogleOAuth } from "../social";
import { createAuthClient } from "@neondatabase/auth/next";
import {
  formatAuthError,
  normalizeAuthErrorResponse,
  toAuthErrorLike,
} from "../errors";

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

  it("turns INVALID_ORIGIN and bare HTTP 403 into actionable trusted-domain messages", async () => {
    const invalidOrigin = await startGoogleOAuth(
      "/dashboard",
      "Fallback error",
      async () => ({
        error: {
          code: "INVALID_ORIGIN",
          message: "HTTP 403",
        },
      })
    );
    assert.equal(invalidOrigin.ok, false);
    if (!invalidOrigin.ok) {
      assert.match(invalidOrigin.error, /Trusted Domains/i);
      assert.match(invalidOrigin.error, /neon neon-auth domain add/i);
    }

    const invalidCallback = formatAuthError(
      { code: "INVALID_CALLBACKURL", error: "Invalid callbackURL" },
      "Fallback",
      "https://preview.example.vercel.app"
    );
    assert.match(invalidCallback, /callback URL/i);
    assert.match(invalidCallback, /preview\.example\.vercel\.app/);

    const bare403 = formatAuthError(
      { status: 403, message: "HTTP 403" },
      "Fallback",
      "https://preview.example.vercel.app"
    );
    assert.match(bare403, /HTTP 403/);
    assert.match(bare403, /Trusted Domains/i);

    const specific403 = formatAuthError(
      { status: 403, message: "HTTP 403: CSRF token mismatch" },
      "Fallback",
      "https://preview.example.vercel.app"
    );
    assert.equal(specific403, "HTTP 403: CSRF token mismatch");

    const canonicalCallback = formatAuthError(
      { code: "INVALID_CALLBACK_URL", message: "Invalid callbackURL" },
      "Fallback",
      "https://preview.example.vercel.app"
    );
    assert.match(canonicalCallback, /callback URL/i);
    assert.match(canonicalCallback, /preview\.example\.vercel\.app/);

    const shadowedMessage = formatAuthError(
      { message: "HTTP 403", error: "Origin is not a trusted domain" },
      "Fallback",
      "https://preview.example.vercel.app"
    );
    assert.match(shadowedMessage, /Trusted Domains/i);
  });

  it("handles real @neondatabase/auth createAuthClient() throwing AuthApiError on 403", async () => {
    const originalFetch = globalThis.fetch;
    const client = createAuthClient();

    const cases: Array<{ body: Record<string, unknown>; expected: RegExp }> = [
      {
        body: { code: "INVALID_ORIGIN", message: "Invalid origin" },
        expected: /Trusted Domains/i,
      },
      {
        body: { code: "INVALID_CALLBACK_URL", message: "Invalid callbackURL" },
        expected: /callback URL/i,
      },
      {
        body: { error: "Origin is not a trusted domain for this project", code: "INVALID_ORIGIN" },
        expected: /Trusted Domains/i,
      },
      {
        body: { error: "HTTP 403" },
        expected: /Trusted Domains/i,
      },
    ];

    try {
      for (const testCase of cases) {
        globalThis.fetch = Object.assign(
          async () => {
            const upstream = new Response(JSON.stringify(testCase.body), {
              status: 403,
              headers: { "content-type": "application/json" },
            });
            return normalizeAuthErrorResponse(upstream);
          },
          { preconnect: originalFetch.preconnect }
        );

        const result = await startGoogleOAuth(
          "/dashboard",
          "Fallback",
          client.signIn.social
        );
        assert.equal(result.ok, false);
        if (!result.ok) {
          assert.match(result.error, testCase.expected);
        }
      }
    } finally {
      globalThis.fetch = originalFetch;
    }

    assert.deepEqual(
      toAuthErrorLike(Object.assign(new Error("HTTP 403"), { statusCode: 403, code: "INVALID_ORIGIN" })),
      { code: "INVALID_ORIGIN", message: "HTTP 403", error: null, status: 403 }
    );
    assert.equal(toAuthErrorLike("boom"), null);
  });
});

describe("normalizeAuthErrorResponse", () => {
  it("copies upstream error into message while preserving status, cookies, cache headers, and dropping transfer headers", async () => {
    const raw = JSON.stringify({
      error: "Origin is not a trusted domain for this project",
      code: "INVALID_ORIGIN",
    });
    const headers = new Headers({
      "content-type": "application/json; charset=utf-8",
      "content-length": String(raw.length),
      "transfer-encoding": "chunked",
      "cache-control": "no-store, private",
    });
    headers.append("set-cookie", "a=1; Path=/; HttpOnly");
    headers.append("set-cookie", "b=2; Path=/; SameSite=Lax");
    const res = new Response(raw, {
      status: 403,
      headers,
    });

    const normalized = await normalizeAuthErrorResponse(res);
    assert.equal(normalized.status, 403);
    assert.equal(normalized.headers.get("content-length"), null);
    assert.equal(normalized.headers.get("transfer-encoding"), null);
    assert.equal(normalized.headers.get("cache-control"), "no-store, private");
    assert.deepEqual(normalized.headers.getSetCookie(), [
      "a=1; Path=/; HttpOnly",
      "b=2; Path=/; SameSite=Lax",
    ]);
    const body = (await normalized.json()) as Record<string, unknown>;
    assert.equal(body.code, "INVALID_ORIGIN");
    assert.equal(body.error, "Origin is not a trusted domain for this project");
    assert.equal(body.message, "Origin is not a trusted domain for this project");
  });

  it("leaves 200 OK, 304, invalid JSON, and already-populated message responses untouched", async () => {
    const okRes = new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    assert.equal(await normalizeAuthErrorResponse(okRes), okRes);

    const notMod = new Response(null, { status: 304 });
    assert.equal(await normalizeAuthErrorResponse(notMod), notMod);

    const invalidJson = new Response("{bad", {
      status: 403,
      headers: { "content-type": "application/json" },
    });
    assert.equal(await normalizeAuthErrorResponse(invalidJson), invalidJson);

    const errWithMsg = new Response(
      JSON.stringify({ error: "x", message: "Custom message" }),
      {
        status: 400,
        headers: { "content-type": "application/json" },
      }
    );
    assert.equal(await normalizeAuthErrorResponse(errWithMsg), errWithMsg);
  });
});
