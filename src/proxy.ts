import { studioSeat } from "@/lib/studio-access";
import { getToken } from "next-auth/jwt";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { activeAccount } from "@/lib/account-status";

const authRoutes = ["/login", "/register"];

export async function proxy(request: NextRequest) {
  const decoded = await getToken({ req: request });
  const { pathname } = request.nextUrl;

  // The token says who signed in, the database says whether they still may: a suspended or deleted
  // account is signed out (cookies cleared), and the role comes from the database, not the token.
  let token = decoded;
  if (decoded) {
    const account = await activeAccount(decoded.id ?? decoded.sub);
    if (!account) {
      // On the sign-in pages a dead session simply counts as signed out (no redirect loop, even if a
      // browser kept the cookie); everywhere else the cookies are cleared first.
      if (authRoutes.includes(pathname)) return NextResponse.next();
      return NextResponse.redirect(new URL("/api/auth/force-signout", request.url));
    }
    if (pathname.startsWith("/dashboard/billing") || pathname.startsWith("/dashboard/team")) {
      const id = decoded.id ?? decoded.sub;
      const seat = id && await studioSeat(id);
      if (!seat || seat.role !== "OWNER") {
        return NextResponse.redirect(new URL("/dashboard?error=access_denied", request.url));
      }
    }
    token = { ...decoded, role: account.role };
  }

  // Root → the public home page, or the account's own home when signed in
  if (pathname === "/") {
    if (!token) return NextResponse.next();
    const dest = token.role === "SUPER_ADMIN" ? "/admin" : "/dashboard";
    return NextResponse.redirect(new URL(dest, request.url));
  }

  // Logged-in user hitting an auth page → send to their home
  if (token && authRoutes.includes(pathname)) {
    const dest = token.role === "SUPER_ADMIN" ? "/admin" : "/dashboard";
    return NextResponse.redirect(new URL(dest, request.url));
  }

  // Unauthenticated user hitting a protected page → send to login
  if (!token && (pathname.startsWith("/dashboard") || pathname.startsWith("/admin"))) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Logged-in but not SUPER_ADMIN hitting an admin route → send to dashboard
  if (token && pathname.startsWith("/admin") && token.role !== "SUPER_ADMIN") {
    const dashboardUrl = new URL("/dashboard", request.url);
    dashboardUrl.searchParams.set("error", "access_denied");
    return NextResponse.redirect(dashboardUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/dashboard/:path*", "/admin/:path*", "/login", "/register"],
};
