import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_REALTIME_TOKEN_TTL_MS,
  signRealtimeToken,
  verifyRealtimeToken,
} from "../realtime-token";
import {
  canAccessWorkspace,
  hasValidBearerSecret,
  pickPublicWidgetSettings,
  safeEqual,
} from "../auth-helpers";
import { validateEmbeddingVectors } from "../services/embedding";
import { isAllowedDocumentType, sanitizeStorageFileName } from "../storage";

function withEnv(
  overrides: Record<string, string | undefined>,
  fn: () => void
): void {
  const env = process.env as Record<string, string | undefined>;
  const previous = new Map<string, string | undefined>();
  for (const key of Object.keys(overrides)) {
    previous.set(key, env[key]);
    if (overrides[key] === undefined) {
      delete env[key];
    } else {
      env[key] = overrides[key];
    }
  }
  try {
    fn();
  } finally {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) {
        delete env[key];
      } else {
        env[key] = value;
      }
    }
  }
}

describe("realtime-token", () => {
  const secret = "test-partykit-admin-secret-32-bytes";
  const baseNow = 1_760_000_000_000;

  it("signs and verifies a valid token with default 15-minute TTL", async () => {
    const signed = await signRealtimeToken({
      roomId: "inbox_ws_1",
      secret,
      nowMs: baseNow,
    });

    assert.equal(signed.expiresAt, baseNow + DEFAULT_REALTIME_TOKEN_TTL_MS);
    assert.match(signed.token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

    const valid = await verifyRealtimeToken({
      roomId: "inbox_ws_1",
      token: signed.token,
      secret,
      nowMs: baseNow + 1_000,
    });
    assert.equal(valid, true);
  });

  it("binds tokens strictly to their roomId", async () => {
    const signed = await signRealtimeToken({
      roomId: "inbox_A",
      secret,
      nowMs: baseNow,
    });

    assert.equal(
      await verifyRealtimeToken({
        roomId: "inbox_B",
        token: signed.token,
        secret,
        nowMs: baseNow,
      }),
      false
    );
    assert.equal(
      await verifyRealtimeToken({
        roomId: "room_A_conv1",
        token: signed.token,
        secret,
        nowMs: baseNow,
      }),
      false
    );
  });

  it("rejects expired tokens strictly at or after expiresAt", async () => {
    const signed = await signRealtimeToken({
      roomId: "inbox_ws_1",
      secret,
      ttlMs: 5_000,
      nowMs: baseNow,
    });

    assert.equal(
      await verifyRealtimeToken({
        roomId: "inbox_ws_1",
        token: signed.token,
        secret,
        nowMs: signed.expiresAt - 1,
      }),
      true
    );
    assert.equal(
      await verifyRealtimeToken({
        roomId: "inbox_ws_1",
        token: signed.token,
        secret,
        nowMs: signed.expiresAt,
      }),
      false
    );
    assert.equal(
      await verifyRealtimeToken({
        roomId: "inbox_ws_1",
        token: signed.token,
        secret,
        nowMs: signed.expiresAt + 1,
      }),
      false
    );
  });

  it("rejects tampered payloads, tampered signatures, and wrong secrets", async () => {
    const signed = await signRealtimeToken({
      roomId: "inbox_ws_1",
      secret,
      ttlMs: 60_000,
      nowMs: baseNow,
    });
    const [payload, sig] = signed.token.split(".");
    const extendedPayload = Buffer.from(
      String(signed.expiresAt + 60_000),
      "utf8"
    ).toString("base64url");
    const tamperedSig = `${sig.slice(0, -1)}${sig.endsWith("A") ? "B" : "A"}`;

    assert.equal(
      await verifyRealtimeToken({
        roomId: "inbox_ws_1",
        token: `${extendedPayload}.${sig}`,
        secret,
        nowMs: baseNow,
      }),
      false
    );
    assert.equal(
      await verifyRealtimeToken({
        roomId: "inbox_ws_1",
        token: `${payload}.${tamperedSig}`,
        secret,
        nowMs: baseNow,
      }),
      false
    );
    assert.equal(
      await verifyRealtimeToken({
        roomId: "inbox_ws_1",
        token: signed.token,
        secret: "wrong-secret",
        nowMs: baseNow,
      }),
      false
    );
  });

  it("rejects missing, malformed, and non-numeric tokens", async () => {
    const nonNumeric = Buffer.from("not-a-number", "utf8").toString("base64url");
    const invalidTokens: Array<string | null | undefined> = [
      null,
      undefined,
      "",
      "no-dot",
      "a.b.c",
      `${nonNumeric}.abcd`,
      "bad+chars.sig",
      ".onlysig",
      "onlypayload.",
    ];

    for (const token of invalidTokens) {
      assert.equal(
        await verifyRealtimeToken({
          roomId: "inbox_ws_1",
          token,
          secret,
          nowMs: baseNow,
        }),
        false
      );
    }
  });

  it("rejects empty roomId or empty secret on sign and verify", async () => {
    await assert.rejects(() =>
      signRealtimeToken({ roomId: "", secret, nowMs: baseNow })
    );
    await assert.rejects(() =>
      signRealtimeToken({ roomId: "inbox_ws_1", secret: "", nowMs: baseNow })
    );
    await assert.rejects(() =>
      signRealtimeToken({ roomId: "inbox_ws_1", secret, ttlMs: 0, nowMs: baseNow })
    );

    const signed = await signRealtimeToken({
      roomId: "inbox_ws_1",
      secret,
      nowMs: baseNow,
    });
    assert.equal(
      await verifyRealtimeToken({
        roomId: "",
        token: signed.token,
        secret,
        nowMs: baseNow,
      }),
      false
    );
    assert.equal(
      await verifyRealtimeToken({
        roomId: "inbox_ws_1",
        token: signed.token,
        secret: "",
        nowMs: baseNow,
      }),
      false
    );
  });
});

describe("auth-helpers", () => {
  it("safeEqual compares UTF-8 strings accurately", () => {
    assert.equal(safeEqual("abc", "abc"), true);
    assert.equal(safeEqual("", ""), true);
    assert.equal(safeEqual("abc", "abd"), false);
    assert.equal(safeEqual("abc", "abcd"), false);
    assert.equal(safeEqual("heyo-👋", "heyo-👋"), true);
    assert.equal(safeEqual("heyo-👋", "heyo-🚀"), false);
  });

  it("hasValidBearerSecret strictly validates Bearer authorization headers", () => {
    assert.equal(hasValidBearerSecret("Bearer top-secret", "top-secret"), true);
    assert.equal(hasValidBearerSecret("Bearer wrong-secret", "top-secret"), false);
    assert.equal(hasValidBearerSecret("Basic top-secret", "top-secret"), false);
    assert.equal(hasValidBearerSecret("bearer top-secret", "top-secret"), false);
    assert.equal(hasValidBearerSecret("Bearer top-secret ", "top-secret"), false);
    assert.equal(hasValidBearerSecret("Bearer top-secret", undefined), false);
    assert.equal(hasValidBearerSecret("Bearer top-secret", ""), false);
    assert.equal(hasValidBearerSecret(null, "top-secret"), false);
    assert.equal(hasValidBearerSecret(undefined, "top-secret"), false);
  });

  it("pickPublicWidgetSettings strips internal configuration fields", () => {
    const fullSettings = {
      workspaceId: "ws_123",
      brandTitle: "Acme Support",
      botDisplayName: "Acme Bot",
      primaryColor: "#0284c7",
      themeMode: "dark",
      position: "right",
      botAvatarType: "sparkle",
      customAvatarUrl: null,
      welcomeMessage: "Hello!",
      allowHumanEscalation: true,
      suggestedQuestions: null,
      allowedDomains: "https://internal.example.com",
      handoffThreshold: 0.72,
      offlineEmailCapture: true,
    };

    const publicSettings = pickPublicWidgetSettings(fullSettings);

    assert.deepEqual(publicSettings, {
      brandTitle: "Acme Support",
      botDisplayName: "Acme Bot",
      primaryColor: "#0284c7",
      themeMode: "dark",
      position: "right",
      botAvatarType: "sparkle",
      customAvatarUrl: "",
      welcomeMessage: "Hello!",
      allowHumanEscalation: true,
      suggestedQuestions: "[]",
    });

    assert.equal("allowedDomains" in publicSettings, false);
    assert.equal("handoffThreshold" in publicSettings, false);
    assert.equal("offlineEmailCapture" in publicSettings, false);
    assert.equal("workspaceId" in publicSettings, false);
  });

  it("canAccessWorkspace gates demo workspace strictly outside production", () => {
    withEnv({ NODE_ENV: "test" }, () => {
      assert.equal(canAccessWorkspace("user_1", "user_1"), true);
      assert.equal(canAccessWorkspace("user_1", "user_2"), false);
      assert.equal(canAccessWorkspace("user_1", null), false);
      assert.equal(canAccessWorkspace("demo-operator-1", null), true);
    });

    withEnv({ NODE_ENV: "production" }, () => {
      assert.equal(canAccessWorkspace("user_1", "user_1"), true);
      assert.equal(canAccessWorkspace("user_1", "user_2"), false);
      assert.equal(canAccessWorkspace("user_1", null), false);
      assert.equal(canAccessWorkspace("demo-operator-1", null), false);
      assert.equal(canAccessWorkspace("demo-operator-1", "demo-operator-1"), true);
    });
  });
});

describe("validateEmbeddingVectors", () => {
  const validVector = () => Array.from({ length: 384 }, (_, i) => i / 384);

  it("accepts 384-dimensional finite vectors matching expectedCount", () => {
    const vectors = [validVector(), validVector()];
    assert.deepEqual(validateEmbeddingVectors(vectors, 2), vectors);
  });

  it("throws on count mismatch, wrong dimension, or non-finite values", () => {
    assert.throws(
      () => validateEmbeddingVectors([validVector()], 2),
      /count mismatch/i
    );
    assert.throws(
      () => validateEmbeddingVectors([new Array<number>(383).fill(0)], 1),
      /dimension/i
    );
    assert.throws(
      () => validateEmbeddingVectors([new Array<number>(385).fill(0)], 1),
      /dimension/i
    );

    const nanVec = validVector();
    nanVec[10] = Number.NaN;
    assert.throws(() => validateEmbeddingVectors([nanVec], 1), /non-finite/i);

    const infVec = validVector();
    infVec[20] = Number.POSITIVE_INFINITY;
    assert.throws(() => validateEmbeddingVectors([infVec], 1), /non-finite/i);
  });
});

describe("storage filename sanitization and document MIME checks", () => {
  it("sanitizes path traversal, unsafe characters, and leading dots", () => {
    assert.equal(sanitizeStorageFileName("../../etc/passwd"), "passwd");
    assert.equal(sanitizeStorageFileName("../../.hidden file (1).pdf"), "hidden_file__1_.pdf");
    assert.equal(sanitizeStorageFileName("..."), "document");
    assert.equal(sanitizeStorageFileName("guide-v2.0.md"), "guide-v2.0.md");
  });

  it("enforces strict extension and MIME type pairing", () => {
    assert.equal(isAllowedDocumentType("manual.pdf", "application/pdf"), true);
    assert.equal(isAllowedDocumentType("MANUAL.PDF", "application/pdf"), true);
    assert.equal(isAllowedDocumentType("faq.md", "text/markdown"), true);
    assert.equal(isAllowedDocumentType("faq.md", "text/x-markdown"), true);
    assert.equal(isAllowedDocumentType("faq.md", "text/plain"), true);
    assert.equal(isAllowedDocumentType("notes.txt", "text/plain"), true);

    assert.equal(isAllowedDocumentType("manual.pdf", "text/plain"), false);
    assert.equal(isAllowedDocumentType("notes.txt", "application/pdf"), false);
    assert.equal(isAllowedDocumentType("notes.txt", "text/markdown"), false);
    assert.equal(isAllowedDocumentType("shell.exe", "application/pdf"), false);
    assert.equal(isAllowedDocumentType("avatar.png", "image/png"), false);
    assert.equal(isAllowedDocumentType("noext", "text/plain"), false);
  });
});
