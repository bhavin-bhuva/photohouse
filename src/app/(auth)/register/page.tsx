export const dynamic = "force-dynamic";

import { getServerT } from "@/lib/i18n/server";
import { pageMetadata } from "@/lib/seo";
import RegisterClientPage from "./RegisterClientPage";

export async function generateMetadata() {
  const t = await getServerT();
  return pageMetadata("/register", `${t.landing.start} | PhotoHouse`, t.landing.meta.description);
}

export default function RegisterPage() {
  return <RegisterClientPage />;
}
