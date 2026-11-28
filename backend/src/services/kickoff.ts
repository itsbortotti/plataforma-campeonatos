/** America/Sao_Paulo não tem horário de verão desde 2019: UTC−3 o ano inteiro. */
export const SAO_PAULO_OFFSET_HOURS = 3;

export function saoPauloLocalToUtc(day: string, time: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  if (
    !year ||
    !month ||
    !date ||
    Number.isNaN(hour) ||
    Number.isNaN(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    throw new Error("Data ou horário inválido.");
  }
  return new Date(Date.UTC(year, month - 1, date, hour + SAO_PAULO_OFFSET_HOURS, minute, 0));
}

/**
 * `date` é YYYY-MM-DD ou ISO.
 * `kickoffTime` HH:mm grava o instante em Brasília.
 * Sem horário, mantém meia-noite UTC (partidas antigas, só a data).
 */
export function resolveKickoffInput(
  date: string,
  kickoffTime?: string | null,
): { date: Date; hasKickoffTime: boolean } {
  const day = date.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw new Error("Data inválida.");
  }
  const time = kickoffTime?.trim() ?? "";
  if (time) {
    if (!/^\d{2}:\d{2}$/.test(time)) throw new Error("Horário inválido. Use HH:mm.");
    return { date: saoPauloLocalToUtc(day, time), hasKickoffTime: true };
  }
  if (date.includes("T")) {
    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) throw new Error("Data inválida.");
    const midnight =
      parsed.getUTCHours() === 0 &&
      parsed.getUTCMinutes() === 0 &&
      parsed.getUTCSeconds() === 0 &&
      parsed.getUTCMilliseconds() === 0;
    return { date: parsed, hasKickoffTime: !midnight };
  }
  return { date: new Date(`${day}T00:00:00.000Z`), hasKickoffTime: false };
}
