import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TIE_BREAK_KINDS, describeRules, rankEntries, type LedgerRow, type ScoreSettings } from "./ranking.js";
import {
  COMMUNITY_TASK_SEEDS,
  OPERATIONAL_TASK_POINTS,
  PAYING_GUEST_POINTS,
  POINTS_REJECTED_MESSAGE,
  SPONSOR_POINTS,
  liveTaskPoints,
  missingTaskSeeds,
  monthStampInside,
  normalizeCatalogPatch,
  parseCatalogBody,
  parseMatchTaskMarks,
  parseMonthTaskBody,
  planScoreRehome,
  prepareMatchTaskMarks,
  taskSaveAction,
  prepareMonthTask,
  withTaskRules,
  type TaskCatalogItem,
} from "./tasks.js";

const HOME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const AWAY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const OTHER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const HOME_PLAYER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const AWAY_PLAYER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const MATCH = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";

const defaults: ScoreSettings = {
  onTimePoints: 1,
  latePoints: -1,
  paidOnTimePoints: 2,
  ratingVotePoints: 1,
  ratingVoteDeadlineHours: 48,
  referralPoints: 3,
  helpLowPoints: 1,
  helpHighPoints: 2,
  helpCapPerMatch: 2,
  presencePoints: 1,
  noShowPoints: -3,
  councilBonusPoints: 2,
};

function catalog(overrides: Partial<TaskCatalogItem> = {}): TaskCatalogItem[] {
  return COMMUNITY_TASK_SEEDS.map((seed, index) => ({
    id: `11111111-1111-4111-8111-11111111110${index + 1}`,
    code: seed.code,
    name: seed.name,
    points: seed.points,
    active: true,
    sortOrder: seed.sortOrder,
    requiresNote: seed.requiresNote,
    scope: seed.scope,
    detail: seed.detail,
    ...overrides,
  }));
}

function task(code: string, rows = catalog()) {
  const found = rows.find((item) => item.code === code);
  if (!found) throw new Error(code);
  return found;
}

function row(partial: Partial<LedgerRow> & Pick<LedgerRow, "playerId" | "name" | "kind" | "points">): LedgerRow {
  return {
    nickname: partial.nickname ?? partial.name,
    teamName: partial.teamName ?? null,
    occurredAt: partial.occurredAt ?? new Date("2026-11-10T15:00:00.000Z"),
    ...partial,
  };
}

describe("escala padrão das tarefas", () => {
  it("deixa operacionais um pouco acima da menor ação positiva, avulso bem mais alto e patrocinador no máximo", () => {
    const smallestPositive = Math.min(
      defaults.onTimePoints,
      defaults.paidOnTimePoints,
      defaults.ratingVotePoints,
      defaults.referralPoints,
      defaults.helpLowPoints,
      defaults.presencePoints,
      defaults.councilBonusPoints,
    );
    expect(smallestPositive).toBe(1);
    expect(OPERATIONAL_TASK_POINTS).toBeGreaterThan(smallestPositive);
    expect(OPERATIONAL_TASK_POINTS).toBeLessThanOrEqual(smallestPositive + 1);
    for (const seed of COMMUNITY_TASK_SEEDS) {
      if (seed.code === "paying_guest" || seed.code === "sponsor") continue;
      expect(seed.points).toBe(OPERATIONAL_TASK_POINTS);
    }
    expect(PAYING_GUEST_POINTS).toBeGreaterThan(defaults.referralPoints);
    expect(PAYING_GUEST_POINTS).toBeGreaterThan(OPERATIONAL_TASK_POINTS * 2);
    expect(SPONSOR_POINTS).toBeGreaterThan(PAYING_GUEST_POINTS);
    expect(Math.max(...COMMUNITY_TASK_SEEDS.map((seed) => seed.points))).toBe(SPONSOR_POINTS);
    expect(COMMUNITY_TASK_SEEDS.find((seed) => seed.code === "sponsor")?.scope).toBe("month");
    expect(COMMUNITY_TASK_SEEDS.find((seed) => seed.code === "paying_guest")?.requiresNote).toBe(true);
  });

  it("grava o mesmo catálogo na migração, sem reescrever o que o admin já mudou", () => {
    const sql = readFileSync(
      new URL("../../prisma/migrations/20261129120000_community_tasks/migration.sql", import.meta.url),
      "utf8",
    );
    const unify = readFileSync(
      new URL("../../prisma/migrations/20261129193000_unify_community_scores/migration.sql", import.meta.url),
      "utf8",
    );
    expect(sql).toContain("ON CONFLICT (\"code\") DO NOTHING");
    for (const seed of COMMUNITY_TASK_SEEDS) {
      expect(sql).toContain(`'${seed.code}'`);
      expect(sql).toContain(`,\n    ${seed.points},\n`);
    }
    expect(unify).toContain("'Ajudar com o material'");
    expect(unify).not.toMatch(/SET\s+"points"/i);
    expect(missingTaskSeeds(["fetch_ball"]).map((seed) => seed.code)).not.toContain("fetch_ball");
    expect(missingTaskSeeds([]).map((seed) => seed.code)).toContain("sponsor");
  });
});

describe("marcação não escolhe pontos", () => {
  it("rejeita pontos enviados pelo cliente", () => {
    const guest = task("paying_guest");
    const parsed = parseMatchTaskMarks({
      marks: [
        {
          playerId: HOME_PLAYER,
          taskId: guest.id,
          active: true,
          note: "Carlos",
          points: 99,
        },
      ],
    });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.message).toBe(POINTS_REJECTED_MESSAGE);

    const month = parseMonthTaskBody({
      taskId: task("sponsor").id,
      playerId: HOME_PLAYER,
      note: "Padaria",
      points: 1,
    });
    expect(month.ok).toBe(false);
    if (!month.ok) expect(month.message).toBe(POINTS_REJECTED_MESSAGE);
  });

  it("usa só o valor do catálogo, mesmo se o objeto trouxer outro número", () => {
    const guest = task("paying_guest");
    const prepared = prepareMatchTaskMarks({
      matchId: MATCH,
    monthKey: "2026-11",
      catalog: catalog(),
      allowedPlayerIds: new Set([HOME_PLAYER]),
      actor: { role: "admin" },
      playerTeamIds: new Map([[HOME_PLAYER, HOME]]),
      matchTeamIds: { homeTeamId: HOME, awayTeamId: AWAY },
      marks: [
        {
          playerId: HOME_PLAYER,
          taskId: guest.id,
          active: true,
          note: "Carlos",
          points: 99,
        } as never,
      ],
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.marks[0]?.points).toBe(PAYING_GUEST_POINTS);
    expect(prepared.marks[0]?.points).not.toBe(99);
    expect(liveTaskPoints(1, [{ active: true, points: prepared.marks[0]!.points }])).toBe(7);
  });
});

describe("permissão do capitão e do admin", () => {
  const ball = () => task("fetch_ball");

  function act(
    actor: { role: "admin" } | { role: "captain"; teamId: string },
    playerId: string,
    allowed: string[],
  ) {
    return prepareMatchTaskMarks({
      matchId: MATCH,
    monthKey: "2026-11",
      catalog: catalog(),
      allowedPlayerIds: new Set(allowed),
      actor,
      playerTeamIds: new Map([
        [HOME_PLAYER, HOME],
        [AWAY_PLAYER, AWAY],
      ]),
      matchTeamIds: { homeTeamId: HOME, awayTeamId: AWAY },
      marks: [{ playerId, taskId: ball().id, active: true }],
    });
  }

  it("deixa o admin marcar os dois times e o capitão só o próprio", () => {
    expect(act({ role: "admin" }, AWAY_PLAYER, [HOME_PLAYER, AWAY_PLAYER]).ok).toBe(true);
    const captain = act({ role: "captain", teamId: HOME }, AWAY_PLAYER, [HOME_PLAYER, AWAY_PLAYER]);
    expect(captain.ok).toBe(false);
    if (!captain.ok) expect(captain.status).toBe(403);

    const own = act({ role: "captain", teamId: HOME }, HOME_PLAYER, [HOME_PLAYER]);
    expect(own.ok).toBe(true);
  });

  it("recusa jogo de outro time para o capitão", () => {
    const prepared = prepareMatchTaskMarks({
      matchId: MATCH,
    monthKey: "2026-11",
      catalog: catalog(),
      allowedPlayerIds: new Set([HOME_PLAYER]),
      actor: { role: "captain", teamId: OTHER },
      playerTeamIds: new Map([[HOME_PLAYER, HOME]]),
      matchTeamIds: { homeTeamId: HOME, awayTeamId: AWAY },
      marks: [{ playerId: HOME_PLAYER, taskId: ball().id, active: true }],
    });
    expect(prepared.ok).toBe(false);
    if (!prepared.ok) expect(prepared.status).toBe(403);
  });

  it("exige observação no avulso e no patrocinador e aceita desmarcar tarefa inativa", () => {
    const guest = task("paying_guest");
    const missing = prepareMatchTaskMarks({
      matchId: MATCH,
    monthKey: "2026-11",
      catalog: catalog(),
      allowedPlayerIds: new Set([HOME_PLAYER]),
      actor: { role: "admin" },
      playerTeamIds: new Map([[HOME_PLAYER, HOME]]),
      matchTeamIds: { homeTeamId: HOME, awayTeamId: AWAY },
      marks: [{ playerId: HOME_PLAYER, taskId: guest.id, active: true, note: " " }],
    });
    expect(missing.ok).toBe(false);

    const inactive = catalog().map((item) =>
      item.code === "fetch_ball" ? { ...item, active: false } : item,
    );
    const turnOn = prepareMatchTaskMarks({
      matchId: MATCH,
    monthKey: "2026-11",
      catalog: inactive,
      allowedPlayerIds: new Set([HOME_PLAYER]),
      actor: { role: "admin" },
      playerTeamIds: new Map([[HOME_PLAYER, HOME]]),
      matchTeamIds: { homeTeamId: HOME, awayTeamId: AWAY },
      marks: [{ playerId: HOME_PLAYER, taskId: task("fetch_ball", inactive).id, active: true }],
    });
    expect(turnOn.ok).toBe(false);
    const turnOff = prepareMatchTaskMarks({
      matchId: MATCH,
    monthKey: "2026-11",
      catalog: inactive,
      allowedPlayerIds: new Set([HOME_PLAYER]),
      actor: { role: "admin" },
      playerTeamIds: new Map([[HOME_PLAYER, HOME]]),
      matchTeamIds: { homeTeamId: HOME, awayTeamId: AWAY },
      marks: [{ playerId: HOME_PLAYER, taskId: task("fetch_ball", inactive).id, active: false }],
    });
    expect(turnOff.ok).toBe(true);

    const keep = prepareMatchTaskMarks({
      matchId: MATCH,
    monthKey: "2026-11",
      catalog: inactive,
      allowedPlayerIds: new Set([HOME_PLAYER]),
      actor: { role: "captain", teamId: HOME },
      playerTeamIds: new Map([[HOME_PLAYER, HOME]]),
      matchTeamIds: { homeTeamId: HOME, awayTeamId: AWAY },
      alreadyActive: new Set([`${HOME_PLAYER}:${task("fetch_ball", inactive).id}`]),
      marks: [{ playerId: HOME_PLAYER, taskId: task("fetch_ball", inactive).id, active: true }],
    });
    expect(keep.ok).toBe(true);
    if (keep.ok) expect(keep.marks[0]?.points).toBe(OPERATIONAL_TASK_POINTS);
  });
});

describe("patrocinador fora do jogo e catálogo", () => {
  it("lança o patrocinador no mês com o ponto do catálogo e recusa tarefa de jogo", () => {
    const sponsor = task("sponsor");
    const month = prepareMonthTask({
      task: { ...sponsor, points: 99 },
      playerId: HOME_PLAYER,
      note: "Padaria do Zé",
      monthKey: "2026-11",
    });
    expect(month.ok).toBe(true);
    if (!month.ok) return;
    expect(month.points).toBe(99);
    expect(month.referenceKey).toBe(`task:sponsor:month:2026-11:${HOME_PLAYER}`);
    expect(monthStampInside("2026-11", new Date("2026-11-20T15:00:00.000Z"))).toBe(true);
    expect(monthStampInside("2026-10", new Date("2026-11-20T15:00:00.000Z"))).toBe(true);

    const ball = prepareMonthTask({
      task: task("fetch_ball"),
      playerId: HOME_PLAYER,
      note: "não",
      monthKey: "2026-11",
    });
    expect(ball.ok).toBe(false);
  });

  it("não empilha o patrocinador em cada jogo e no lançamento do mês", () => {
    const sponsor = task("sponsor");
    const otherMatch = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2";
    const shared = {
      catalog: catalog(),
      allowedPlayerIds: new Set([HOME_PLAYER]),
      actor: { role: "admin" as const },
      playerTeamIds: new Map([[HOME_PLAYER, HOME]]),
      matchTeamIds: { homeTeamId: HOME, awayTeamId: AWAY },
      monthKey: "2026-11",
      marks: [
        {
          playerId: HOME_PLAYER,
          taskId: sponsor.id,
          active: true,
          note: "Padaria do Zé",
        },
      ],
    };
    const first = prepareMatchTaskMarks({ ...shared, matchId: MATCH });
    const second = prepareMatchTaskMarks({ ...shared, matchId: otherMatch });
    const standalone = prepareMonthTask({
      task: sponsor,
      playerId: HOME_PLAYER,
      note: "Padaria do Zé",
      monthKey: "2026-11",
    });
    expect(first.ok && second.ok && standalone.ok).toBe(true);
    if (!first.ok || !second.ok || !standalone.ok) return;
    expect(first.marks[0]?.referenceKey).toBe(standalone.referenceKey);
    expect(second.marks[0]?.referenceKey).toBe(standalone.referenceKey);
    expect(first.marks[0]?.points).toBe(SPONSOR_POINTS);

    const nextMonth = prepareMatchTaskMarks({ ...shared, matchId: MATCH, monthKey: "2026-12" });
    expect(nextMonth.ok).toBe(true);
    if (!nextMonth.ok) return;
    expect(nextMonth.marks[0]?.referenceKey).not.toBe(standalone.referenceKey);

    const ball = prepareMatchTaskMarks({
      ...shared,
      matchId: MATCH,
      marks: [{ playerId: HOME_PLAYER, taskId: task("fetch_ball").id, active: true }],
    });
    const ballAgain = prepareMatchTaskMarks({
      ...shared,
      matchId: otherMatch,
      marks: [{ playerId: HOME_PLAYER, taskId: task("fetch_ball").id, active: true }],
    });
    expect(ball.ok && ballAgain.ok).toBe(true);
    if (!ball.ok || !ballAgain.ok) return;
    expect(ball.marks[0]?.referenceKey).not.toBe(ballAgain.marks[0]?.referenceKey);
  });

  it("não apaga o patrocinador do mês quando o jogo só reenvia a célula desligada", () => {
    const sponsor = task("sponsor");
    const shared = {
      catalog: catalog(),
      allowedPlayerIds: new Set([HOME_PLAYER]),
      actor: { role: "admin" as const },
      playerTeamIds: new Map([[HOME_PLAYER, HOME]]),
      matchTeamIds: { homeTeamId: HOME, awayTeamId: AWAY },
      matchId: MATCH,
      monthKey: "2026-11",
    };
    const stale = prepareMatchTaskMarks({
      ...shared,
      marks: [{ playerId: HOME_PLAYER, taskId: sponsor.id, active: false }],
    });
    const turnedOff = prepareMatchTaskMarks({
      ...shared,
      marks: [{ playerId: HOME_PLAYER, taskId: sponsor.id, active: false, explicit: true }],
    });
    expect(stale.ok && turnedOff.ok).toBe(true);
    if (!stale.ok || !turnedOff.ok) return;
    expect(stale.marks).toEqual([]);
    expect(turnedOff.marks[0]?.active).toBe(false);
    expect(turnedOff.marks[0]?.referenceKey).toBe(`task:sponsor:month:2026-11:${HOME_PLAYER}`);
  });

  it("a configuração edita nome, pontos, ativo e ordem", () => {
    const rows = catalog();
    const saved = normalizeCatalogPatch(
      rows.map((item, index) => ({
        id: item.id,
        name: index === 0 ? "Buscar as bolas" : item.name,
        points: index === 0 ? 3 : item.points,
        active: index !== 1,
        sortOrder: item.sortOrder,
      })),
      rows.map((item) => item.id),
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.patches[0]?.points).toBe(3);
    expect(saved.patches[1]?.active).toBe(false);
    expect(normalizeCatalogPatch(saved.patches.slice(1), rows.map((item) => item.id)).ok).toBe(false);
    expect(
      normalizeCatalogPatch(
        saved.patches.map((item) => ({ ...item, points: 0 })),
        rows.map((item) => item.id),
      ).ok,
    ).toBe(false);
    expect(parseCatalogBody({ tasks: saved.patches, points: 8 }).ok).toBe(false);
  });
});

describe("ranking e como funciona", () => {
  it("soma a tarefa no mês e não usa ela no desempate", () => {
    const ranked = rankEntries([
      row({ playerId: "a", name: "Ana", kind: "task", points: SPONSOR_POINTS }),
      row({ playerId: "b", name: "Bruno", kind: "on_time", points: 1 }),
      row({ playerId: "b", name: "Bruno", kind: "task", points: SPONSOR_POINTS }),
    ]);
    expect(ranked[0]?.name).toBe("Bruno");
    expect(ranked[0]?.points).toBe(SPONSOR_POINTS + 1);
    expect(ranked[0]?.tieBreakPoints).toBe(1);
    expect(ranked[1]?.points).toBe(SPONSOR_POINTS);
    expect(ranked[1]?.tieBreakPoints).toBe(0);
    expect(TIE_BREAK_KINDS.has("task")).toBe(false);
  });

  it("lista as tarefas ativas a partir do catálogo, na ordem, sem apagar as regras antigas", () => {
    const rows = catalog().map((item) =>
      item.code === "water" ? { ...item, active: false } : item,
    );
    const rules = withTaskRules(describeRules(defaults), rows);
    expect(rules.find((rule) => rule.id === "paid_on_time")?.pointsLabel).toBe("+2");
    expect(rules.find((rule) => rule.id === "no_show")?.pointsLabel).toBe("-3");
    const tasks = rules.filter((rule) => rule.id.startsWith("task:"));
    expect(tasks.map((rule) => rule.id)).not.toContain("task:water");
    expect(tasks[0]?.id).toBe("task:store_gear");
    expect(tasks[0]?.label).toBe("Ajudar com o material");
    expect(tasks.at(-1)?.pointsLabel).toBe("+12");
    expect(tasks).toHaveLength(COMMUNITY_TASK_SEEDS.length - 1);
    expect(rules.find((rule) => rule.id === "help")).toBeUndefined();
    expect(rules.find((rule) => rule.id === "referral")).toBeUndefined();
  });
});

describe("save depois da unificação", () => {
  it("não cria outra linha se a marca antiga já está no jogo", () => {
    expect(taskSaveAction({ active: true, canonicalLive: false, otherLive: 1 })).toBe("keep");
    expect(taskSaveAction({ active: true, canonicalLive: false, otherLive: 2 })).toBe("keep");
    expect(taskSaveAction({ active: false, canonicalLive: false, otherLive: 2 })).toBe("reverse");
    expect(taskSaveAction({ active: true, canonicalLive: true, otherLive: 1 })).toBe("update");
    expect(taskSaveAction({ active: true, canonicalLive: false, otherLive: 0 })).toBe("create");
  });
});

describe("unificação sem mudar o ranking", () => {
  it("move ajuda e indicação para a tarefa nova e conserva os pontos", () => {
    const entries = [
      { id: "1", kind: "help", points: 1, taskCode: null },
      { id: "2", kind: "task", points: 2, taskCode: "fetch_ball" },
      { id: "3", kind: "task", points: 2, taskCode: "water" },
      { id: "4", kind: "referral", points: 3, taskCode: null },
      { id: "5", kind: "task", points: 6, taskCode: "paying_guest" },
      { id: "6", kind: "on_time", points: 1, taskCode: null },
      { id: "7", kind: "task", points: 12, taskCode: "sponsor" },
    ];
    const moves = planScoreRehome(entries);
    const moved = new Map(moves.map((move) => [move.id, move]));
    expect(moved.get("1")).toMatchObject({ toTaskCode: "store_gear", points: 1 });
    expect(moved.get("2")).toMatchObject({ toTaskCode: "store_gear", points: 2 });
    expect(moved.get("3")).toMatchObject({ toTaskCode: "store_gear", points: 2 });
    expect(moved.get("4")).toMatchObject({ toTaskCode: "paying_guest", points: 3 });
    expect(moved.has("5")).toBe(false);
    expect(moved.has("6")).toBe(false);
    expect(moved.has("7")).toBe(false);
    const before = entries.reduce((sum, entry) => sum + entry.points, 0);
    const after = entries.reduce((sum, entry) => sum + (moved.get(entry.id)?.points ?? entry.points), 0);
    expect(after).toBe(before);
  });
});
