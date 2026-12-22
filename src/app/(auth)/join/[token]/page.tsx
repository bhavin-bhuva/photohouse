import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { getServerT } from "@/lib/i18n/server";
import { JoinClientPage } from "./JoinClientPage";

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getServerT();
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const invite = await db.studioInvite.findUnique({
    where: { tokenHash, expiresAt: { gt: new Date() } },
    select: {
      email: true,
      studio: {
        select: {
          members: {
            where: { role: "OWNER" },
            take: 1,
            select: { user: { select: { studioProfile: { select: { studioName: true } } } } },
          },
        },
      },
    },
  });
  return (
    <main className="mx-auto my-20 max-w-md space-y-5 rounded-2xl border border-neutral-300 p-8">
      {invite ? (
        <>
          <h1 className="text-2xl font-medium">{t.join.title}</h1>
          <p>{invite.studio.members[0]?.user.studioProfile?.studioName}</p>
          <JoinClientPage token={token} email={invite.email} />
        </>
      ) : (
        <p>{t.join.invalid}</p>
      )}
    </main>
  );
}
