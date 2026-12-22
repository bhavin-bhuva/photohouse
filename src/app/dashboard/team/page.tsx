import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { getServerLocale, getServerT } from "@/lib/i18n/server";
import { studioSeat } from "@/lib/studio-access";
import { TeamClient } from "./TeamClient";

export default async function TeamPage() {
  const session = await getServerSession(authOptions);
  const seat = session && (await studioSeat(session.user.id));
  if (seat?.role !== "OWNER") redirect("/dashboard?error=access_denied");
  const { studioId } = seat;
  const [members, invites, t, locale] = await Promise.all([
    db.studioMember.findMany({
      where: { studioId },
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
      select: { role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
    }),
    db.studioInvite.findMany({
      where: { studioId, expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: "desc" },
      select: { id: true, email: true, expiresAt: true },
    }),
    getServerT(),
    getServerLocale(),
  ]);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <Link className="text-sm text-neutral-500" href="/dashboard">
        ← {t.dashboard.title}
      </Link>
      <h1 className="text-2xl font-medium">{t.team.title}</h1>
      <TeamClient
        members={members.map(({ user, role, createdAt }) => ({
          ...user,
          role,
          joined: date.format(createdAt),
        }))}
        invites={invites.map(({ id, email, expiresAt }) => ({ id, email, expires: date.format(expiresAt) }))}
      />
    </main>
  );
}
