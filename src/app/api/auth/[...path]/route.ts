import "@/lib/dns-bootstrap";
import { auth } from "@/lib/auth/server";
import { normalizeAuthErrorResponse } from "@/lib/auth/errors";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const rawHandlers = auth.handler();

type AuthRouteMethod = keyof typeof rawHandlers;
type AuthHandlerContext = { params: Promise<{ path: string[] }> };

/**
 * Retries only idempotent GET/HEAD requests on transient Neon Auth upstream
 * cold-starts or 502 timeouts. Non-idempotent mutations pass through once
 * without buffering request bodies.
 */
async function handleIdempotentWithRetry(
  method: "GET",
  request: NextRequest,
  context: AuthHandlerContext
): Promise<Response> {
  const handler = rawHandlers[method];
  if (!handler) {
    return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
  }

  const maxRetries = 2;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await handler(request, context);
      if (response.status === 502 && attempt < maxRetries) {
        console.warn(
          `[auth-proxy] Neon Auth returned 502 on ${request.nextUrl.pathname}, retrying attempt ${attempt + 1}...`
        );
        await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
        continue;
      }
      return normalizeAuthErrorResponse(response);
    } catch (err) {
      if (attempt < maxRetries) {
        console.warn(
          `[auth-proxy] Transient error on ${request.nextUrl.pathname}, retrying attempt ${attempt + 1}...`,
          err
        );
        await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }

  return NextResponse.json(
    { error: "Service temporarily unavailable. Please retry." },
    { status: 502 }
  );
}

async function handlePassthrough(
  method: AuthRouteMethod,
  request: NextRequest,
  context: AuthHandlerContext
): Promise<Response> {
  const handler = rawHandlers[method];
  if (!handler) {
    return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
  }
  const response = await handler(request, context);
  return normalizeAuthErrorResponse(response);
}

export async function GET(request: NextRequest, context: AuthHandlerContext) {
  return handleIdempotentWithRetry("GET", request, context);
}

export async function POST(request: NextRequest, context: AuthHandlerContext) {
  return handlePassthrough("POST", request, context);
}

export async function PUT(request: NextRequest, context: AuthHandlerContext) {
  return handlePassthrough("PUT", request, context);
}

export async function DELETE(request: NextRequest, context: AuthHandlerContext) {
  return handlePassthrough("DELETE", request, context);
}

export async function PATCH(request: NextRequest, context: AuthHandlerContext) {
  return handlePassthrough("PATCH", request, context);
}
