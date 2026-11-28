export const SAO_PAULO_TZ = "America/Sao_Paulo";

/** Formata data de partida/API (ISO completo ou YYYY-MM-DD) sem "Invalid Date". */
export function formatDate(
  dateStr: string | null | undefined,
  options: Intl.DateTimeFormatOptions = {
    day: "2-digit",
    month: "short",
  },
): string {
  if (!dateStr) return "—";
  const day = dateStr.slice(0, 10);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? new Date(`${day}T12:00:00`)
    : new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR", options);
}

/** Data e, quando a partida tem horário, a hora em Brasília. */
export function formatMatchWhen(
  dateStr: string | null | undefined,
  options: Intl.DateTimeFormatOptions = {
    day: "2-digit",
    month: "short",
  },
  hasKickoffTime = false,
): string {
  if (!dateStr) return "—";
  if (!hasKickoffTime) return formatDate(dateStr, options);
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    ...options,
    hour: "2-digit",
    minute: "2-digit",
    timeZone: SAO_PAULO_TZ,
  }).format(d);
}

/**
 * Dia civil da partida para o calendário do editor.
 * Sem horário, usa a data gravada (YYYY-MM-DD do ISO). Com horário, o dia em Brasília.
 */
export function matchCalendarDate(
  dateStr: string | null | undefined,
  hasKickoffTime?: boolean,
): Date | undefined {
  if (!dateStr) return undefined;
  let source = dateStr.slice(0, 10);
  if (hasKickoffTime) {
    const instant = new Date(dateStr);
    if (Number.isNaN(instant.getTime())) return undefined;
    source = new Intl.DateTimeFormat("en-CA", {
      timeZone: SAO_PAULO_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(instant);
  }
  const match = source.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** HH:mm em Brasília para o campo do editor. Vazio se a partida só tem data. */
export function kickoffTimeValue(
  dateStr: string | null | undefined,
  hasKickoffTime?: boolean,
): string {
  if (!dateStr || !hasKickoffTime) return "";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: SAO_PAULO_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour}:${minute}`;
}
