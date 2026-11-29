export type AccessProfile = {
  unrestricted: boolean;
  capabilities: string[];
};

export function canAccess(access: AccessProfile | null | undefined, required: string[] | null): boolean {
  if (!required || required.length === 0) return true;
  if (!access) return false;
  if (access.unrestricted) return true;
  return required.some((capability) => access.capabilities.includes(capability));
}

export function adminPageCapabilities(pathname: string): string[] | null {
  if (pathname.includes("/live")) return ["run_live_match", "manage_fixtures"];
  if (pathname.startsWith("/admin/campeonatos") || pathname.startsWith("/admin/configuracoes") || pathname.startsWith("/admin/avisos")) {
    return ["manage_league"];
  }
  if (pathname.startsWith("/admin/times")) return ["manage_teams"];
  if (pathname.startsWith("/admin/partidas")) return ["manage_fixtures", "run_live_match"];
  if (pathname.startsWith("/admin/jogadores") || pathname.startsWith("/admin/cadastros")) return ["manage_players"];
  if (pathname.startsWith("/admin/cartoes")) return ["manage_cards"];
  if (pathname.startsWith("/admin/usuarios")) return ["manage_users"];
  if (pathname.startsWith("/admin/perfis")) return ["assign_roles"];
  if (pathname.startsWith("/admin/auditoria")) return ["view_audit"];
  return null;
}
