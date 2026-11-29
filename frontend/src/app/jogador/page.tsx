import { PlayerPortal } from "@/components/player/PlayerPortal";
import { SiteNoticeBanner } from "@/components/SiteNoticeBanner";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata({
  title: "Portal do jogador",
  description: "Mensalidade, pagamento e métricas do jogador da SFL.",
  path: "/jogador",
});

export default async function JogadorPortalPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; novo?: string }>;
}) {
  const { token, novo } = await searchParams;
  return (
    <>
      <SiteNoticeBanner />
      <PlayerPortal initialToken={token} initialMode={novo === "1" ? "register" : "login"} />
    </>
  );
}
