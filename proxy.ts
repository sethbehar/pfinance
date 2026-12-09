import { NextResponse, type NextRequest } from "next/server";

/**
 * Local-only guard. The dev server binds to 127.0.0.1, but a web page in your browser could
 * still try to call it (CSRF) or reach it via DNS rebinding. So:
 *  - the Host header must be localhost / 127.0.0.1 / [::1]
 *  - state-changing requests must come from this same origin
 */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

export function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (!LOCAL_HOST.test(host)) return new NextResponse("Forbidden: local access only", { status: 403 });
  if (request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("origin");
    const fetchSite = request.headers.get("sec-fetch-site");
    const sameOrigin = origin ? new URL(origin).host === host : fetchSite === "same-origin";
    if (!sameOrigin) return new NextResponse("Forbidden: cross-origin request", { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
