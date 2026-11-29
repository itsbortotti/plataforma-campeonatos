import { PlayerPortal } from "@/components/player/PlayerPortal";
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
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return <PlayerPortal initialToken={token} />;
}
