// Run with npx tsx --test scripts/e2e/owner-suspension.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { proxy } from "@/proxy";
import { GET as forceSignOut } from "@/app/api/auth/force-signout/route";

test("suspending the studio owner sends a signed-in member to login on the next request", async (t) => {
  const load = createRequire(import.meta.url);
  const owner = { isSuspended: false };
  t.mock.method(load("next-auth/jwt"), "getToken", async () => ({ id: "member" }));
  t.mock.method(load("next/headers"), "cookies", async () => ({
    has: (name: string) => name === "next-auth.session-token",
  }));
  const original = db.user.findUnique;
  t.after(() => {
    db.user.findUnique = original;
  });
  Object.assign(db.user, {
    findUnique: async () => ({
      role: "PHOTOGRAPHER",
      isSuspended: false,
      studioMember: { studio: { members: [{ user: owner }] } },
    }),
  });

  const request = () => proxy(new NextRequest("http://localhost/dashboard/events/example"));
  assert.equal((await request()).headers.get("x-middleware-next"), "1");

  owner.isSuspended = true;
  const response = await request();
  assert.equal(response.headers.get("location"), "http://localhost/api/auth/force-signout");
  const signOut = await forceSignOut();
  assert.equal(new URL(signOut.headers.get("location")!).pathname, "/login");
  assert.equal(signOut.cookies.get("next-auth.session-token")?.maxAge, 0);
});
