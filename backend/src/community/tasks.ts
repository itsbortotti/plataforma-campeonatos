import { z } from "zod";
import { entryInMonth, monthKeyOf, signedPoints, type RuleLine } from "./ranking.js";

/**
 * Escala já usada na Comunidade: a menor ação positiva vale +1
 * (chegar na hora, presença, voto, ajuda menor) e a maior vale +3 (indicação).
 * Operacionais ficam em +2, um pouco acima da menor. Avulso pagante em +6.
 * Patrocinador em +12, o máximo. O admin muda isso na configuração.
 */
export const OPERATIONAL_TASK_POINTS = 2;
export const PAYING_GUEST_POINTS = 6;
export const SPONSOR_POINTS = 12;

const MATCH_DETAIL =
  "Tarefa do jogo. Capitão ou admin marca e desmarca na rodada. Os pontos vêm da configuração, não da marcação.";

export const COMMUNITY_TASK_SEEDS = [
  {
    code: "fetch_ball",
    name: "Buscar a bola",
    points: OPERATIONAL_TASK_POINTS,
    sortOrder: 10,
    requiresNote: false,
    scope: "match" as const,
    detail: `Levar a bola até o jogo. ${MATCH_DETAIL}`,
  },
  {
    code: "carry_bags",
    name: "Descer e subir as bolsas",
    points: OPERATIONAL_TASK_POINTS,
    sortOrder: 20,
    requiresNote: false,
    scope: "match" as const,
    detail: `Descer as bolsas antes do jogo e subir depois. ${MATCH_DETAIL}`,
  },
  {
    code: "uniforms",
    name: "Ajudar o capitão com os uniformes",
    points: OPERATIONAL_TASK_POINTS,
    sortOrder: 30,
    requiresNote: false,
    scope: "match" as const,
    detail: `Ajudar o capitão com os uniformes do time. ${MATCH_DETAIL}`,
  },
  {
    code: "water",
    name: "Encher e repor a água",
    points: OPERATIONAL_TASK_POINTS,
    sortOrder: 40,
    requiresNote: false,
    scope: "match" as const,
    detail: `Encher e repor a água durante o jogo. ${MATCH_DETAIL}`,
  },
  {
    code: "store_gear",
    name: "Ajudar com o material",
    points: OPERATIONAL_TASK_POINTS,
    sortOrder: 10,
    requiresNote: false,
    scope: "match" as const,
    detail:
      "Bola, bolsas, água, uniformes e guardar o material. Uma marca por jogo. Capitão ou admin marca. Os pontos vêm da configuração.",
  },
  {
    code: "live_stats",
    name: "Marcar as estatísticas ao vivo no app",
    points: OPERATIONAL_TASK_POINTS,
    sortOrder: 20,
    requiresNote: false,
    scope: "match" as const,
    detail: `Marcar as estatísticas ao vivo no aplicativo. ${MATCH_DETAIL}`,
  },
  {
    code: "paying_guest",
    name: "Trazer um avulso pagante",
    points: PAYING_GUEST_POINTS,
    sortOrder: 30,
    requiresNote: true,
    scope: "match" as const,
    detail:
      "Pontuação alta por trazer um avulso que pagou. Anote o nome na marcação do jogo. Os pontos vêm da configuração.",
  },
  {
    code: "sponsor",
    name: "Trazer patrocinador",
    points: SPONSOR_POINTS,
    sortOrder: 40,
    requiresNote: true,
    scope: "month" as const,
    detail:
      "A maior pontuação da Comunidade, uma vez por jogador no mês. Pode ser marcada num jogo ou num lançamento avulso, com o nome do patrocinador. Marcar de novo no mesmo mês atualiza a mesma marca. Os pontos vêm da configuração.",
  },
] as const;

/** Tarefas que repetiam a ajuda antiga. A que fica é store_gear. */
export const ABSORBED_TASK_CODES = new Set([
  "fetch_ball",
  "carry_bags",
  "uniforms",
  "water",
]);

export const MATERIAL_TASK_CODE = "store_gear";
export const GUEST_TASK_CODE = "paying_guest";

export type ScoreRehome = {
  id: string;
  points: number;
  toTaskCode: typeof MATERIAL_TASK_CODE | typeof GUEST_TASK_CODE;
};

/**
 * Move o lançamento para a entrada que fica, sem alterar os pontos.
 * Ajuda antiga e as tarefas de bola/bolsas/água/uniforme viram "Ajudar com o material".
 * Indicar jogador vira "Trazer um avulso pagante".
 */
export function planScoreRehome(
  entries: Array<{ id: string; kind: string; points: number; taskCode: string | null }>,
): ScoreRehome[] {
  const moves: ScoreRehome[] = [];
  for (const entry of entries) {
    if (entry.kind === "help" || (entry.taskCode != null && ABSORBED_TASK_CODES.has(entry.taskCode))) {
      moves.push({ id: entry.id, points: entry.points, toTaskCode: MATERIAL_TASK_CODE });
    } else if (entry.kind === "referral") {
      moves.push({ id: entry.id, points: entry.points, toTaskCode: GUEST_TASK_CODE });
    }
  }
  return moves;
}

export type TaskScope = "match" | "month";

export type TaskCatalogItem = {
  id: string;
  code: string;
  name: string;
  points: number;
  active: boolean;
  sortOrder: number;
  requiresNote: boolean;
  scope: TaskScope;
  detail: string;
};

export type CatalogPatch = {
  id: string;
  name: string;
  points: number;
  active: boolean;
  sortOrder: number;
};

export type TaskToggle = {
  playerId: string;
  taskId: string;
  active: boolean;
  note?: string | null;
  /**
   * Tarefa de mês: sem isto, active false não apaga a marca.
   * O cliente só envia quando a pessoa mudou o estado que a tela carregou.
   */
  explicit?: boolean;
};

export type PreparedTaskMark = {
  playerId: string;
  taskId: string;
  code: string;
  points: number;
  active: boolean;
  note: string | null;
  referenceKey: string;
};

export const POINTS_REJECTED_MESSAGE =
  "A marcação não aceita pontos. O valor de cada tarefa vem da configuração.";

const NOTE_MESSAGE = "Informe o nome do avulso ou do patrocinador.";

export function missingTaskSeeds(existingCodes: Iterable<string>) {
  const have = new Set(existingCodes);
  return COMMUNITY_TASK_SEEDS.filter((seed) => !have.has(seed.code));
}

export function taskReferenceKey(code: string, matchId: string, playerId: string) {
  return `task:${code}:${matchId}:${playerId}`;
}

/**
 * O save do jogo não pode criar outra linha se a unificação deixou a marca
 * com a chave antiga. Nesse caso os pontos ficam como estão.
 */
export function taskSaveAction(input: {
  active: boolean;
  canonicalLive: boolean;
  otherLive: number;
}): "reverse" | "update" | "keep" | "create" {
  if (!input.active) return "reverse";
  if (input.canonicalLive) return "update";
  if (input.otherLive > 0) return "keep";
  return "create";
}

export function monthTaskReferenceKey(code: string, playerId: string, monthKey: string) {
  return `task:${code}:month:${monthKey}:${playerId}`;
}

/** Tarefa de jogo vale por partida. Tarefa de mês vale uma vez por jogador naquele mês. */
export function referenceKeyForTask(
  task: Pick<TaskCatalogItem, "code" | "scope">,
  input: { matchId: string; playerId: string; monthKey: string },
) {
  if (task.scope === "month") {
    return monthTaskReferenceKey(task.code, input.playerId, input.monthKey);
  }
  return taskReferenceKey(task.code, input.matchId, input.playerId);
}

export function occurredAtForMonth(monthKey: string, now = new Date()): Date {
  if (monthKeyOf(now) === monthKey) return now;
  return new Date(`${monthKey}-15T12:00:00.000-03:00`);
}

export function withTaskRules(rules: RuleLine[], tasks: TaskCatalogItem[]): RuleLine[] {
  const extra = [...tasks]
    .filter((task) => task.active)
    .sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "pt-BR"),
    )
    .map((task) => ({
      id: `task:${task.code}`,
      label: task.name,
      pointsLabel: signedPoints(task.points),
      detail: task.detail,
    }));
  return [...rules, ...extra];
}

export function liveTaskPoints(
  basePoints: number,
  tasks: Array<{ active: boolean; points: number }>,
): number {
  return tasks.reduce(
    (total, task) => total + (task.active ? task.points : 0),
    basePoints,
  );
}

function hasPointsKey(value: unknown, depth = 0): boolean {
  if (depth > 8 || value == null || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some((item) => hasPointsKey(item, depth + 1));
  for (const [key, child] of Object.entries(value)) {
    if (key === "points" || key === "pontos") return true;
    if (hasPointsKey(child, depth + 1)) return true;
  }
  return false;
}

const toggleSchema = z
  .object({
    playerId: z.string().uuid(),
    taskId: z.string().uuid(),
    active: z.boolean(),
    note: z.string().max(160).nullable().optional(),
    explicit: z.boolean().optional(),
  })
  .strict();

const matchMarksSchema = z
  .object({
    marks: z.array(toggleSchema).max(4000),
  })
  .strict();

const catalogItemSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    points: z.number().int(),
    active: z.boolean(),
    sortOrder: z.number().int(),
  })
  .strict();

const catalogSchema = z
  .object({
    tasks: z.array(catalogItemSchema).min(1).max(100),
  })
  .strict();

const monthSchema = z
  .object({
    taskId: z.string().uuid(),
    playerId: z.string().uuid(),
    note: z.string().max(160).nullable().optional(),
    month: z.string().optional(),
  })
  .strict();

function rejectedPoints<T>(body: unknown): { ok: false; message: string } | null {
  if (hasPointsKey(body)) return { ok: false, message: POINTS_REJECTED_MESSAGE };
  return null;
}

function zodMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (issue && issue.code === "unrecognized_keys") {
    const keys = "keys" in issue ? issue.keys : [];
    if (keys.includes("points") || keys.includes("pontos")) return POINTS_REJECTED_MESSAGE;
    return "A marcação só aceita jogador, tarefa, ligado ou desligado e observação.";
  }
  return "Envio inválido.";
}

export function parseMatchTaskMarks(
  body: unknown,
): { ok: true; marks: TaskToggle[] } | { ok: false; message: string } {
  const rejected = rejectedPoints(body);
  if (rejected) return rejected;
  const parsed = matchMarksSchema.safeParse(body);
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  return { ok: true, marks: parsed.data.marks };
}

export function parseCatalogBody(
  body: unknown,
): { ok: true; tasks: CatalogPatch[] } | { ok: false; message: string } {
  const parsed = catalogSchema.safeParse(body);
  if (!parsed.success) return { ok: false, message: "Catálogo inválido." };
  return { ok: true, tasks: parsed.data.tasks };
}

export function parseMonthTaskBody(
  body: unknown,
):
  | { ok: true; taskId: string; playerId: string; note: string | null; month?: string }
  | { ok: false; message: string } {
  const rejected = rejectedPoints(body);
  if (rejected) return rejected;
  const parsed = monthSchema.safeParse(body);
  if (!parsed.success) {
    if (parsed.error.issues.some((issue) => issue.code === "unrecognized_keys")) {
      return { ok: false, message: POINTS_REJECTED_MESSAGE };
    }
    return { ok: false, message: "Envio inválido." };
  }
  return {
    ok: true,
    taskId: parsed.data.taskId,
    playerId: parsed.data.playerId,
    note: parsed.data.note ?? null,
    month: parsed.data.month,
  };
}

export function normalizeCatalogPatch(
  patches: CatalogPatch[],
  existingIds: string[],
): { ok: true; patches: CatalogPatch[] } | { ok: false; message: string } {
  if (patches.length !== existingIds.length) {
    return { ok: false, message: "Envie o catálogo inteiro de tarefas." };
  }
  const seen = new Set<string>();
  const normalized: CatalogPatch[] = [];
  for (const patch of patches) {
    if (seen.has(patch.id)) return { ok: false, message: "Tarefa repetida no catálogo." };
    seen.add(patch.id);
    if (!existingIds.includes(patch.id)) {
      return { ok: false, message: "Tarefa não encontrada." };
    }
    const name = patch.name.trim();
    if (name.length < 2 || name.length > 80) {
      return { ok: false, message: "O nome da tarefa precisa ter de 2 a 80 caracteres." };
    }
    if (!Number.isInteger(patch.points) || patch.points < 1 || patch.points > 50) {
      return { ok: false, message: "Os pontos da tarefa ficam entre 1 e 50." };
    }
    if (!Number.isInteger(patch.sortOrder) || patch.sortOrder < 0 || patch.sortOrder > 999) {
      return { ok: false, message: "A ordem fica entre 0 e 999." };
    }
    if (typeof patch.active !== "boolean") {
      return { ok: false, message: "Diga se a tarefa está ativa." };
    }
    normalized.push({
      id: patch.id,
      name,
      points: patch.points,
      active: patch.active,
      sortOrder: patch.sortOrder,
    });
  }
  for (const id of existingIds) {
    if (!seen.has(id)) return { ok: false, message: "Envie o catálogo inteiro de tarefas." };
  }
  return { ok: true, patches: normalized };
}

function cleanNote(
  note: string | null | undefined,
  required: boolean,
  active: boolean,
): string | null | { error: string } {
  if (!active) return null;
  const text = note?.trim() ?? "";
  if (!required) {
    if (text.length > 120) return { error: "A observação passa de 120 caracteres." };
    return text.length > 0 ? text : null;
  }
  if (text.length < 2 || text.length > 120) return { error: NOTE_MESSAGE };
  return text;
}

export function prepareMatchTaskMarks(input: {
  marks: TaskToggle[];
  catalog: TaskCatalogItem[];
  allowedPlayerIds: ReadonlySet<string>;
  actor: { role: "admin" } | { role: "captain"; teamId: string };
  playerTeamIds: ReadonlyMap<string, string>;
  matchTeamIds: { homeTeamId: string; awayTeamId: string };
  matchId: string;
  monthKey: string;
  /** Marca que já existe. Tarefa inativa não ganha marca nova, mas a antiga pode ser salva de novo. */
  alreadyActive?: ReadonlySet<string>;
}): { ok: true; marks: PreparedTaskMark[] } | { ok: false; status: number; message: string } {
  if (input.actor.role === "captain") {
    const { homeTeamId, awayTeamId } = input.matchTeamIds;
    if (homeTeamId !== input.actor.teamId && awayTeamId !== input.actor.teamId) {
      return { ok: false, status: 403, message: "Partida de outro time." };
    }
  }

  const byId = new Map(input.catalog.map((task) => [task.id, task]));
  const seen = new Set<string>();
  const prepared: PreparedTaskMark[] = [];

  for (const mark of input.marks) {
    const teamId = input.playerTeamIds.get(mark.playerId);
    if (input.actor.role === "captain" && teamId && teamId !== input.actor.teamId) {
      return {
        ok: false,
        status: 403,
        message: "O capitão só marca jogadores do próprio time.",
      };
    }
    if (!input.allowedPlayerIds.has(mark.playerId)) {
      return input.actor.role === "captain"
        ? { ok: false, status: 403, message: "O capitão só marca jogadores do próprio time." }
        : { ok: false, status: 400, message: "Jogador fora deste jogo." };
    }

    const slot = `${mark.playerId}:${mark.taskId}`;
    if (seen.has(slot)) {
      return { ok: false, status: 400, message: "Tarefa repetida para o mesmo jogador." };
    }
    seen.add(slot);

    const task = byId.get(mark.taskId);
    if (!task) return { ok: false, status: 400, message: "Tarefa não encontrada." };
    if (
      mark.active &&
      !task.active &&
      !input.alreadyActive?.has(`${mark.playerId}:${mark.taskId}`)
    ) {
      return {
        ok: false,
        status: 400,
        message: `${task.name} está inativa. Ative na configuração para marcar de novo.`,
      };
    }
    if (task.scope === "month" && !mark.active && !mark.explicit) continue;
    const note = cleanNote(mark.note, task.requiresNote, mark.active);
    if (typeof note === "object" && note) {
      return { ok: false, status: 400, message: note.error };
    }
    prepared.push({
      playerId: mark.playerId,
      taskId: task.id,
      code: task.code,
      points: task.points,
      active: mark.active,
      note,
      referenceKey: referenceKeyForTask(task, {
        matchId: input.matchId,
        playerId: mark.playerId,
        monthKey: input.monthKey,
      }),
    });
  }

  return { ok: true, marks: prepared };
}

export function prepareMonthTask(input: {
  task: TaskCatalogItem | undefined;
  playerId: string;
  note?: string | null;
  monthKey: string;
}):
  | { ok: true; points: number; note: string; referenceKey: string; code: string; taskId: string }
  | { ok: false; message: string } {
  const task = input.task;
  if (!task) return { ok: false, message: "Tarefa não encontrada." };
  if (task.scope !== "month") {
    return { ok: false, message: "Essa tarefa só é marcada dentro do jogo." };
  }
  if (!task.active) {
    return { ok: false, message: `${task.name} está inativa.` };
  }
  const note = cleanNote(input.note, true, true);
  if (typeof note === "object" && note) return { ok: false, message: note.error };
  if (!note) return { ok: false, message: NOTE_MESSAGE };
  return {
    ok: true,
    points: task.points,
    note,
    code: task.code,
    taskId: task.id,
    referenceKey: monthTaskReferenceKey(task.code, input.playerId, input.monthKey),
  };
}

export function monthStampInside(monthKey: string, now = new Date()): boolean {
  return entryInMonth(occurredAtForMonth(monthKey, now), monthKey);
}
