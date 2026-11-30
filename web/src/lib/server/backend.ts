/**
 * The backend URL holder and the forwarding helper behind the BFF route
 * (ARCH decisions A10 and A15). This is the only code that knows where
 * FastAPI is: `API_BASE_URL` is read here and nowhere else, so the value
 * never reaches the browser.
 *
 * The helper relays and does not interpret. The request body is handed to
 * the upstream call as a stream and the upstream body is returned as a
 * stream — neither is read into memory here, so a multi-megabyte upload
 * and a minutes-long `text/event-stream` pass through as they arrive. The
 * upstream status code and body always win; the only response this module
 * creates is the 502 for a backend that cannot be reached. No timeout and
 * no retry: a multi-step plan can run for minutes.
 */

/** The one response the BFF creates: FastAPI could not be reached. */
export const BACKEND_UNREACHABLE_DETAIL = "backend unreachable";

export class BackendUnreachableError extends Error {
  constructor(options?: { cause?: unknown }) {
    super(BACKEND_UNREACHABLE_DETAIL, options);
    this.name = "BackendUnreachableError";
  }
}

const DEFAULT_BASE_URL = "http://127.0.0.1:8000";

// The request headers the backend cares about. `x-user-id` and
// `content-length` are forwarded only when the client sent them; the
// backend's before-the-body 413 gate reads the declared length, so a
// huge upload is cut off as early through the BFF as it is directly.
const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "content-type",
  "content-length",
  "x-user-id",
];

// Framing headers that describe the upstream connection, not the payload
// the browser receives.
const DROPPED_RESPONSE_HEADERS = [
  "connection",
  "content-encoding",
  "content-length",
  "transfer-encoding",
];

/**
 * The 502 response: the same bytes every time, but a fresh `Response`
 * each call — a response body can be read once, so one shared instance
 * would carry its JSON to the first caller and an empty body to every
 * later one.
 */
export function backendUnreachableResponse(): Response {
  return new Response(
    JSON.stringify({ detail: BACKEND_UNREACHABLE_DETAIL }),
    {
      status: 502,
      headers: { "Content-Type": "application/json" },
    },
  );
}

/**
 * Forward one request to `${API_BASE_URL}${upstreamPath}` with the same
 * method, query string, body and forwarded headers, and return the
 * upstream response with its status, content type and body relayed.
 *
 * `upstreamPath` is the path below `API_BASE_URL`, already
 * percent-encoded by the caller (`/tenants/{tenantId}/...`).
 *
 * Throws `BackendUnreachableError` when the upstream call itself fails
 * (connection refused, reset, DNS) — before any status was received. A
 * stream that ends after the status was relayed simply ends.
 */
export async function forwardToBackend(
  request: Request,
  upstreamPath: string,
): Promise<Response> {
  // Assembled as text: the query is appended as Next handed it over, never
  // parsed and re-serialised here. (Next's own request adapter has already
  // form-encoded a `%20` in a query value as `+`; FastAPI decodes both to
  // a space, so it reads the same parameters.)
  const base = (process.env.API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const url = `${base}${upstreamPath}${new URL(request.url).search}`;

  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }

  let upstream: Response;
  try {
    // `duplex: "half"` is what lets the body be a stream the request
    // forwards as it is read.
    upstream = await fetch(url, {
      method: request.method,
      headers,
      body: request.body ?? undefined,
      ...(request.body ? { duplex: "half" } : {}),
      redirect: "manual",
    });
  } catch (error) {
    throw new BackendUnreachableError({ cause: error });
  }

  const responseHeaders = new Headers(upstream.headers);
  for (const name of DROPPED_RESPONSE_HEADERS) responseHeaders.delete(name);
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
