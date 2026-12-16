import { NextResponse } from "next/server";
import { cookies } from "next/headers";

/**
 * Clears all NextAuth session cookies and redirects to /login.
 * Used when a JWT token references a user that no longer exists in the database.
 */
export async function GET() {
  const cookieStore = await cookies();

  const sessionCookieNames = [
    "next-auth.session-token",
    "__Secure-next-auth.session-token",
    "__Host-next-auth.csrf-token",
    "next-auth.csrf-token",
    "next-auth.callback-url",
  ];

  const response = NextResponse.redirect(
    new URL("/login", process.env.NEXTAUTH_URL ?? "http://localhost:3000")
  );

  for (const name of sessionCookieNames) {
    if (cookieStore.has(name)) {
      // A __Secure-/__Host- cookie is only replaced by one with the same attributes (Secure, path /):
      // a plain delete is ignored by the browser on https, and the user would stay signed in.
      response.cookies.set(name, "", {
        maxAge: 0,
        path: "/",
        secure: name.startsWith("__Secure-") || name.startsWith("__Host-"),
        httpOnly: true,
        sameSite: "lax",
      });
    }
  }

  return response;
}
