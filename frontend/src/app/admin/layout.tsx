import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { apiGet } from "@/lib/api-server";
import { getSeasons, getCurrentSeason } from "@/lib/queries";
import { AdminSidebar, AdminMobileMenu } from "@/components/admin/AdminSidebar";
import { AdminAccessGate } from "@/components/admin/AdminAccessGate";
import type { AccessProfile } from "@/lib/access";
import { AdminScopeSwitcher } from "@/components/admin/AdminScopeSwitcher";
import { SeasonWorkspaceNav } from "@/components/admin/SeasonWorkspaceNav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { UserMenu } from "@/components/UserMenu";

// O proxy grava a URL real. Sem isso o layout não distingue a súmula.
const LIVE_SUMULA_PATH = /^\/admin\/partidas\/[^/]+\/live\/?$/;

export default async function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let me: {
    user: { role: string };
    memberships?: Array<{ role: string }>;
    access?: AccessProfile;
  };
  try {
    me = await apiGet("/api/auth/me");
  } catch {
    const pathname = (await headers()).get("x-pathname") ?? "";
    // No carregamento completo este layout corre junto com o da súmula.
    // Redirecionar aqui apaga o aviso de sessão e trata 5xx como logout.
    if (LIVE_SUMULA_PATH.test(pathname)) {
      return children;
    }
    redirect("/master/login");
  }
  const access: AccessProfile = me.access ?? {
    unrestricted: me.user.role === "admin",
    capabilities: [],
  };
  let pendingCount = 0;
  try {
    const queue = await apiGet<{ count: number }>("/api/admin/registrations");
    pendingCount = queue.count;
  } catch {
    pendingCount = 0;
  }

  const memberships = me.memberships ?? [];
  const canAdmin =
    me.user.role === "admin" ||
    memberships.some((m) => m.role === "owner" || m.role === "league_admin");
  if (!canAdmin) {
    redirect("/");
  }

  const [seasons, currentSeason] = await Promise.all([
    getSeasons(),
    getCurrentSeason(),
  ]);

  return (
    <div className="flex min-h-screen">
      <Suspense
        fallback={
          <div
            aria-hidden
            className="hidden md:block w-[248px] shrink-0"
          />
        }
      >
        <AdminSidebar access={access} pendingCount={pendingCount} />
      </Suspense>
      <div className="flex-1 min-w-0 flex flex-col overflow-auto md:h-screen">
        <header className="sticky top-0 z-40 border-b border-border/40 bg-background/90 backdrop-blur-xl">
          <div className="flex items-center gap-3 px-4 sm:px-6 py-3">
            <Suspense fallback={null}>
              <AdminMobileMenu access={access} pendingCount={pendingCount} />
            </Suspense>
            <div className="min-w-0 flex-1">
              <Suspense fallback={null}>
                <AdminScopeSwitcher
                  seasons={seasons}
                  currentSeasonId={currentSeason?.id ?? ""}
                />
              </Suspense>
            </div>
            <div className="ml-auto flex items-center gap-2 [&_a]:text-foreground [&_button]:text-foreground">
              <UserMenu />
              <ThemeToggle />
            </div>
          </div>
          <div className="px-4 sm:px-6">
            <Suspense fallback={null}>
              <SeasonWorkspaceNav access={access} />
            </Suspense>
          </div>
        </header>
        <main className="flex-1 p-4 sm:p-6 flex justify-center">
          <div className="w-full max-w-7xl">
            <AdminAccessGate access={access}>{children}</AdminAccessGate>
          </div>
        </main>
      </div>
    </div>
  );
}
