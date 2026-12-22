export const dynamic = "force-dynamic";

import { getServerT } from "@/lib/i18n/server";
import { pageMetadata } from "@/lib/seo";
import LoginClientPage from "./LoginClientPage";

export async function generateMetadata() {
  const t = await getServerT();
  return pageMetadata("/login", `${t.nav.signIn} | PhotoHouse`, t.landing.meta.description);
}

export default function LoginPage() {
  return <LoginClientPage />;
}
