import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic route guard. It only checks that the `pb_session` hint cookie exists, so
 * logged-out visitors are redirected before any page renders. It is NOT the security
 * boundary: the API validates the real session on every request.
 */
const SESSION_HINT_COOKIE = "pb_session";
const PROTECTED_PREFIXES = [
  "/dashboard",
  "/settings",
  "/onboarding",
  "/customers",
  "/sales",
  "/products",
  "/payments",
  "/expenses",
  "/tasks",
  "/inventory",
  "/reports",
  "/suppliers",
  "/purchases",
  "/collections",
  "/messages",
  "/admin",
  "/assistant",
  "/import",
];
const GUEST_ONLY = ["/login", "/signup"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = request.cookies.has(SESSION_HINT_COOKIE);

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (isProtected && !hasSession) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  if (GUEST_ONLY.includes(pathname) && hasSession) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/admin/:path*",
    "/assistant/:path*",
    "/import/:path*",
    "/settings/:path*",
    "/customers/:path*",
    "/sales/:path*",
    "/products/:path*",
    "/payments/:path*",
    "/expenses/:path*",
    "/tasks/:path*",
    "/inventory/:path*",
    "/reports/:path*",
    "/suppliers/:path*",
    "/purchases/:path*",
    "/collections/:path*",
    "/messages/:path*",
    "/onboarding",
    "/login",
    "/signup",
  ],
};
