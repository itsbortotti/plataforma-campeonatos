import Link from "next/link";
import { redirect } from "next/navigation";
import { apiGet } from "@/lib/api-server";
import { ApiError } from "@/lib/api-error";

type Me = {
  user: { role: string };
  memberships?: Array<{ role: string }>;
};

function canOperateLiveSheet(me: Me): boolean {
  if (me.user.role === "admin") return true;
  return (me.memberships ?? []).some(
    (membership) =>
      membership.role === "owner" || membership.role === "league_admin",
  );
}

function LiveBlocked({
  title,
  message,
}: {
  title: string;
  message: string;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border/60 bg-card p-6">
        <h1 className="text-xl font-black">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
        <Link
          href="/admin/partidas"
          className="mt-4 inline-block text-sm font-semibold underline"
        >
          Voltar às partidas
        </Link>
      </div>
    </div>
  );
}

export default async function LiveLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let me: Me;
  try {
    me = await apiGet<Me>("/api/auth/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirect("/master/login?erro=sessao");
    }
    const message =
      error instanceof ApiError
        ? error.message
        : "Não foi possível confirmar o acesso. Tente de novo.";
    return (
      <LiveBlocked title="Não foi possível abrir a súmula" message={message} />
    );
  }

  if (!canOperateLiveSheet(me)) {
    return (
      <LiveBlocked
        title="Sem permissão"
        message="Sua conta não opera a súmula ao vivo. Peça um perfil de Admin da liga ao dono."
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 overflow-auto bg-background">
      {children}
    </div>
  );
}
