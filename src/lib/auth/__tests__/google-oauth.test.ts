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
});

describe("startGoogleOAuth", () => {
  it("returns ok: true when signIn.social succeeds", async () => {
    let received: { provider: string; callbackURL: string } | null = null;
    const result = await startGoogleOAuth(
      "/dashboard",
      "Fallback error",
      async (opts) => {
        received = opts;
        return { error: null };
      }
    );

    assert.deepEqual(received, { provider: "google", callbackURL: "/dashboard" });
    assert.deepEqual(result, { ok: true });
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
