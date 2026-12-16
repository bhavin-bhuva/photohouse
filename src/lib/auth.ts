import { type NextAuthOptions, type Session } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { getSetting, SETTING_KEYS } from "./platform-settings";
import { clientIp } from "@/lib/client-ip";
import { activeAccount } from "@/lib/account-status";

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        if (!credentials?.email || !credentials?.password) return null;

        const email = credentials.email.trim().toLowerCase();
        if (!email) return null;

        const user = await db.user.findUnique({
          where: { email },
          select: {
            id:              true,
            email:           true,
            name:            true,
            role:            true,
            passwordHash:    true,
            isSuspended:     true,
            suspendedReason: true,
          },
        });
        if (!user) return null;

        const valid = await bcrypt.compare(credentials.password, user.passwordHash);
        if (!valid) return null;

        // ── Suspension check ────────────────────────────────────────────────
        if (user.isSuspended) {
          const supportEmail = (await getSetting(SETTING_KEYS.SUPPORT_EMAIL)) || "support@photohouse.com";
          const reason       = user.suspendedReason?.trim() || "No reason provided";
          throw new Error(
            `Your account has been suspended. Reason: ${reason}. Contact support at ${supportEmail}`
          );
        }

        // ── Record login timestamp + IP (fire and forget) ───────────────────
        const rawHeaders = req?.headers;
        const ip = clientIp(rawHeaders as Parameters<typeof clientIp>[0]);

        db.user
          .update({ where: { id: user.id }, data: { lastLoginAt: new Date(), lastLoginIp: ip } })
          .catch((e) => console.error("[auth] Failed to update lastLoginAt:", e));

        return { id: user.id, email: user.email, name: user.name, role: user.role };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = (user as unknown as { role: "PHOTOGRAPHER" | "SUPER_ADMIN" }).role;
        return token;
      }
      // Every session read re-checks the account: suspended or deleted → no session; role from the DB.
      // Recomputed on every read, so an account that is unsuspended again works without a new sign-in.
      const account = await activeAccount(token.id);
      if (!account) return { ...token, revoked: true };
      token.role = account.role;
      delete token.revoked;
      return token;
    },
    session({ session, token }) {
      // An empty object makes getServerSession() return null, so every action and route sees no session
      if (token?.revoked) return {} as typeof session;
      if (token && session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role;
      }
      return session;
    },
  },
};

export function isSuperAdmin(session: Session | null): boolean {
  return session?.user?.role === "SUPER_ADMIN";
}
