import { currentMonthKey, isMonthKey } from "../billing/domain.js";

/** Brasil sem horário de verão desde 2019: o mês civil é UTC−3 o ano inteiro. */
const SAO_PAULO_OFFSET = "-03:00";

export const TIE_BREAK_RULE =
  "Em empate nos pontos, fica na frente quem somou mais pontos de pontualidade (chegar na hora e atrasar) e de presença (aparecer e faltar sem avisar). Se continuar empatado, o nome em ordem alfabética decide.";

export const SCORE_KINDS = [
  "on_time",
  "late",
  "paid_on_time",
  "rating_vote",
  "referral",
  "help",
  "presence",
  "no_show",
  "council_bonus",
] as const;

export type ScoreKind = (typeof SCORE_KINDS)[number];

export const TIE_BREAK_KINDS = new Set<ScoreKind>([
  "on_time",
  "late",
  "presence",
  "no_show",
]);

export const KIND_LABEL: Record<ScoreKind, string> = {
  on_time: "Chegar na hora",
  late: "Atrasar",
  paid_on_time: "Pagar em dia",
  rating_vote: "Votar nas notas",
  referral: "Indicar jogador",
  help: "Ajudar na organização",
  presence: "Presença",
  no_show: "Falta sem avisar",
  council_bonus: "Bônus do conselho",
};

export type ScoreSettings = {
  onTimePoints: number;
  latePoints: number;
  paidOnTimePoints: number;
  ratingVotePoints: number;
  ratingVoteDeadlineHours: number;
  referralPoints: number;
  helpLowPoints: number;
  helpHighPoints: number;
  helpCapPerMatch: number;
  presencePoints: number;
  noShowPoints: number;
  councilBonusPoints: number;
};

export type LedgerRow = {
  playerId: string;
  name: string;
  nickname: string;
  teamName: string | null;
  kind: ScoreKind;
  points: number;
  occurredAt: Date;
};

export type CloseRow = {
  monthKey: string;
  championPlayerId: string;
  championName: string;
  championNickname: string;
  championPoints: number;
  tieBreakPoints: number;
  prizeMonth: string;
  waived: boolean;
  prizeNote: string;
};

export type RankedPlayer = {
  position: number;
  playerId: string;
  name: string;
  nickname: string;
  teamName: string | null;
  points: number;
  tieBreakPoints: number;
};

export type HistoryMonth = {
  month: string;
  monthLabel: string;
  closed: boolean;
  provisional: boolean;
  championPlayerId: string | null;
  championName: string | null;
  championNickname: string | null;
  championPoints: number | null;
  prizeMonth: string | null;
  waived: boolean;
  prizeNote: string | null;
};

export type CommunityBoard = {
  month: string;
  monthLabel: string;
  isCurrent: boolean;
  closed: boolean;
  champion: HistoryMonth | null;
  ranking: RankedPlayer[];
  history: HistoryMonth[];
};

export function monthKeyOf(date: Date): string {
  return currentMonthKey(date);
}

export function monthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function nextMonthKey(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}`;
}

/** Intervalo [início, fim) do mês civil em America/Sao_Paulo. */
export function monthWindow(monthKey: string): { start: Date; end: Date } {
  if (!isMonthKey(monthKey)) {
    throw new Error("Mês inválido.");
  }
  const start = new Date(`${monthKey}-01T00:00:00${SAO_PAULO_OFFSET}`);
  const end = new Date(`${nextMonthKey(monthKey)}-01T00:00:00${SAO_PAULO_OFFSET}`);
  return { start, end };
}

export function entryInMonth(date: Date, monthKey: string): boolean {
  const { start, end } = monthWindow(monthKey);
  const time = date.getTime();
  return time >= start.getTime() && time < end.getTime();
}

export function signedPoints(points: number): string {
  if (points > 0) return `+${points}`;
  return String(points);
}

export function helpChoices(settings: ScoreSettings): number[] {
  const values = [settings.helpLowPoints, settings.helpHighPoints].filter(
    (points, index, all) =>
      points >= 1 &&
      points <= settings.helpCapPerMatch &&
      all.indexOf(points) === index,
  );
  return values.sort((a, b) => a - b);
}

export function helpChoiceAllowed(points: number, settings: ScoreSettings): boolean {
  return helpChoices(settings).includes(points);
}

/**
 * Início do dia civil do vencimento em America/Sao_Paulo.
 * `dueDate` de cobrança é meia-noite UTC do dia civil, não o instante em Brasília.
 */
export function dueDateKickoffCutoff(dueDate: Date): Date {
  const key = dueDate.toISOString().slice(0, 10);
  return new Date(`${key}T00:00:00-03:00`);
}

/**
 * Apito da regra de pagar em dia.
 * Com horário, o instante real. Sem horário, a data gravada é meia-noite UTC
 * do dia civil, então o apito é o início desse dia em Brasília.
 */
function kickoffForPayment(date: Date, hasKickoffTime: boolean): Date {
  if (hasKickoffTime) return date;
  return dueDateKickoffCutoff(date);
}

/**
 * Primeiro apito a partir do vencimento. Partida só com data no próprio dia
 * entra; apito da véspera (ainda no UTC do vencimento) não.
 */
export function nextKickoffOnOrAfter(
  dueDate: Date,
  matches: Array<{ date: Date; hasKickoffTime: boolean }>,
): Date | null {
  const cutoff = dueDateKickoffCutoff(dueDate).getTime();
  let best: Date | null = null;
  for (const match of matches) {
    const kickoff = kickoffForPayment(match.date, match.hasKickoffTime);
    if (kickoff.getTime() < cutoff) continue;
    if (!best || kickoff.getTime() < best.getTime()) best = kickoff;
  }
  return best;
}

/** Pagou antes do apito da próxima rodada. Sem próxima rodada, não pontua. */
export function paidBeforeNextRound(paidAt: Date, nextKickoff: Date | null): boolean {
  if (!nextKickoff) return false;
  return paidAt.getTime() < nextKickoff.getTime();
}

export function ratingVoteDeadline(matchDate: Date, hours: number): Date {
  return new Date(matchDate.getTime() + hours * 60 * 60 * 1000);
}

export function ratingVoteOnTime(now: Date, matchDate: Date, hours: number): boolean {
  return now.getTime() <= ratingVoteDeadline(matchDate, hours).getTime();
}

export function compareRanking(
  a: Pick<RankedPlayer, "points" | "tieBreakPoints" | "name">,
  b: Pick<RankedPlayer, "points" | "tieBreakPoints" | "name">,
): number {
  if (b.points !== a.points) return b.points - a.points;
  if (b.tieBreakPoints !== a.tieBreakPoints) return b.tieBreakPoints - a.tieBreakPoints;
  return a.name.localeCompare(b.name, "pt-BR");
}

export function rankEntries(entries: LedgerRow[]): RankedPlayer[] {
  const map = new Map<string, RankedPlayer>();
  for (const entry of entries) {
    let row = map.get(entry.playerId);
    if (!row) {
      row = {
        position: 0,
        playerId: entry.playerId,
        name: entry.name,
        nickname: entry.nickname,
        teamName: entry.teamName,
        points: 0,
        tieBreakPoints: 0,
      };
      map.set(entry.playerId, row);
    }
    if (!row.teamName && entry.teamName) row.teamName = entry.teamName;
    row.points += entry.points;
    if (TIE_BREAK_KINDS.has(entry.kind)) row.tieBreakPoints += entry.points;
  }
  return [...map.values()].sort(compareRanking).map((row, index) => ({
    ...row,
    position: index + 1,
  }));
}

function historyFromClose(close: CloseRow): HistoryMonth {
  return {
    month: close.monthKey,
    monthLabel: monthLabel(close.monthKey),
    closed: true,
    provisional: false,
    championPlayerId: close.championPlayerId,
    championName: close.championName,
    championNickname: close.championNickname,
    championPoints: close.championPoints,
    prizeMonth: close.prizeMonth,
    waived: close.waived,
    prizeNote: close.prizeNote,
  };
}

function historyFromRanking(month: string, ranking: RankedPlayer[]): HistoryMonth {
  const leader = ranking[0] ?? null;
  return {
    month,
    monthLabel: monthLabel(month),
    closed: false,
    provisional: Boolean(leader),
    championPlayerId: leader?.playerId ?? null,
    championName: leader?.name ?? null,
    championNickname: leader?.nickname ?? null,
    championPoints: leader?.points ?? null,
    prizeMonth: null,
    waived: false,
    prizeNote: null,
  };
}

export function buildBoard(input: {
  entries: LedgerRow[];
  closes: CloseRow[];
  focusMonth: string;
  now?: Date;
}): CommunityBoard {
  const now = input.now ?? new Date();
  const current = monthKeyOf(now);
  const byMonth = new Map<string, LedgerRow[]>();
  for (const entry of input.entries) {
    const month = monthKeyOf(entry.occurredAt);
    const list = byMonth.get(month) ?? [];
    list.push(entry);
    byMonth.set(month, list);
  }
  const closeByMonth = new Map(input.closes.map((close) => [close.monthKey, close]));
  const focusRanking = rankEntries(byMonth.get(input.focusMonth) ?? []);
  const focusClose = closeByMonth.get(input.focusMonth) ?? null;

  const months = new Set<string>([...byMonth.keys(), ...closeByMonth.keys()]);
  months.delete(input.focusMonth);
  const history = [...months].sort((a, b) => b.localeCompare(a))
    .map((month) => {
      const close = closeByMonth.get(month);
      if (close) return historyFromClose(close);
      return historyFromRanking(month, rankEntries(byMonth.get(month) ?? []));
    });

  return {
    month: input.focusMonth,
    monthLabel: monthLabel(input.focusMonth),
    isCurrent: input.focusMonth === current,
    closed: Boolean(focusClose),
    champion: focusClose
      ? historyFromClose(focusClose)
      : focusRanking[0]
        ? historyFromRanking(input.focusMonth, focusRanking)
        : null,
    ranking: focusRanking,
    history,
  };
}

export type RuleLine = {
  id: string;
  label: string;
  pointsLabel: string;
  detail: string;
};

export function describeRules(settings: ScoreSettings): RuleLine[] {
  const help = helpChoices(settings)
    .map((points) => signedPoints(points))
    .join(" ou ");
  return [
    {
      id: "on_time",
      label: KIND_LABEL.on_time,
      pointsLabel: signedPoints(settings.onTimePoints),
      detail: "Capitão ou admin lança por jogo.",
    },
    {
      id: "late",
      label: KIND_LABEL.late,
      pointsLabel: signedPoints(settings.latePoints),
      detail: "Capitão ou admin lança por jogo.",
    },
    {
      id: "paid_on_time",
      label: KIND_LABEL.paid_on_time,
      pointsLabel: signedPoints(settings.paidOnTimePoints),
      detail:
        "Automático quando a mensalidade ou a multa é quitada antes do apito da próxima partida do time a partir do vencimento, na baixa do Asaas ou na baixa manual. Sem essa partida, o ponto não entra.",
    },
    {
      id: "rating_vote",
      label: KIND_LABEL.rating_vote,
      pointsLabel: signedPoints(settings.ratingVotePoints),
      detail:
        "Automático, uma vez por rodada, quando o voto das Notas é salvo dentro da janela.",
    },
    {
      id: "referral",
      label: KIND_LABEL.referral,
      pointsLabel: signedPoints(settings.referralPoints),
      detail: "O admin aprova quando o jogador indicado entra em campo.",
    },
    {
      id: "help",
      label: KIND_LABEL.help,
      pointsLabel: help || signedPoints(settings.helpLowPoints),
      detail: `Bola, colete, montar o jogo ou apitar. Teto de ${settings.helpCapPerMatch} ponto(s) por jogo e por pessoa. Capitão ou admin lança.`,
    },
    {
      id: "presence",
      label: KIND_LABEL.presence,
      pointsLabel: signedPoints(settings.presencePoints),
      detail:
        "Confirmou e apareceu. Lançamento manual: o sistema não tem confirmação de presença.",
    },
    {
      id: "no_show",
      label: KIND_LABEL.no_show,
      pointsLabel: signedPoints(settings.noShowPoints),
      detail:
        "Confirmou e faltou sem avisar. Lançamento manual, pelo mesmo motivo.",
    },
    {
      id: "council_bonus",
      label: KIND_LABEL.council_bonus,
      pointsLabel: signedPoints(settings.councilBonusPoints),
      detail: "Lançamento manual do admin.",
    },
  ];
}

export function assertSettings(input: ScoreSettings): string | null {
  const fields: Array<[number, string]> = [
    [input.onTimePoints, "Chegar na hora"],
    [input.latePoints, "Atrasar"],
    [input.paidOnTimePoints, "Pagar em dia"],
    [input.ratingVotePoints, "Votar nas notas"],
    [input.referralPoints, "Indicar jogador"],
    [input.presencePoints, "Presença"],
    [input.noShowPoints, "Falta sem avisar"],
    [input.councilBonusPoints, "Bônus do conselho"],
  ];
  for (const [value, label] of fields) {
    if (!Number.isInteger(value) || value < -50 || value > 50) {
      return `${label} precisa ser um inteiro entre -50 e 50.`;
    }
  }
  if (
    !Number.isInteger(input.helpLowPoints) ||
    input.helpLowPoints < 1 ||
    input.helpLowPoints > 20 ||
    !Number.isInteger(input.helpHighPoints) ||
    input.helpHighPoints < 1 ||
    input.helpHighPoints > 20
  ) {
    return "A ajuda vale de 1 a 20 pontos.";
  }
  if (
    !Number.isInteger(input.helpCapPerMatch) ||
    input.helpCapPerMatch < Math.max(input.helpLowPoints, input.helpHighPoints) ||
    input.helpCapPerMatch > 20
  ) {
    return "O teto por jogo precisa ser pelo menos o maior valor de ajuda.";
  }
  if (
    !Number.isInteger(input.ratingVoteDeadlineHours) ||
    input.ratingVoteDeadlineHours < 1 ||
    input.ratingVoteDeadlineHours > 336
  ) {
    return "O prazo do voto fica entre 1 e 336 horas.";
  }
  return null;
}
