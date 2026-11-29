"use client";

import { usePathname } from "next/navigation";
import { adminPageCapabilities, canAccess, type AccessProfile } from "@/lib/access";

export function AdminAccessGate({
  access,
  children,
}: {
  access: AccessProfile;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  if (canAccess(access, adminPageCapabilities(pathname))) return children;
  return (
    <div className="rounded-2xl border border-border/60 bg-card p-6">
      <h1 className="text-xl font-black">Sem permissão</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Seu perfil não inclui esta área. Peça ao dono para ajustar os perfis de acesso.
      </p>
    </div>
  );
}
