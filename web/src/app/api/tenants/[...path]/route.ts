/**
 * The BFF: one generic pass-through route (ARCH decision A10). Every
 * `/api/tenants/{tenantId}/...` request is forwarded to the backend's
 * `/tenants/{tenantId}/...` and the upstream response is returned as it
 * is — status, content type and body, streamed.
 *
 * This file only reads the incoming request: where the backend is, which
 * headers are forwarded and the error rule live in `lib/server/backend.ts`.
 * The single response this route produces is the 502 for an unreachable
 * backend.
 */

import {
  BackendUnreachableError,
  backendUnreachableResponse,
  forwardToBackend,
} from "@/lib/server/backend";

// Always this Node process, never cached: every request is a live call.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ path: string[] }> };

async function passThrough(request: Request, context: RouteContext): Promise<Response> {
  const { path } = await context.params;
  // `path` is [tenantId, ...rest]; the params arrive decoded, so each
  // segment is encoded again here.
  const upstreamPath = `/tenants/${path.map(encodeURIComponent).join("/")}`;
  try {
    return await forwardToBackend(request, upstreamPath);
  } catch (error) {
    if (error instanceof BackendUnreachableError) return backendUnreachableResponse();
    throw error;
  }
}

export { passThrough as DELETE, passThrough as GET, passThrough as POST };
