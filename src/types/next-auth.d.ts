import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email: string;
      name?: string | null;
      role: "PHOTOGRAPHER" | "SUPER_ADMIN";
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: "PHOTOGRAPHER" | "SUPER_ADMIN";
    /** Set when the account was suspended or deleted after sign-in (see lib/account-status.ts) */
    revoked?: boolean;
  }
}
