import { describe, expect, it } from "vitest";
import type { Player } from "@prisma/client";
import { mapEvent, mapPlayer, mapPlayerAdmin } from "./mappers.js";

function player(email: string): Player {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Fulano da Silva",
    nickname: "Fu",
    position: "ATA",
    photoUrl: null,
    email,
    phone: "+5511988887777",
    cpf: "39053344705",
    passwordHash: "$2a$hash-secreto",
    registrationStatus: "approved",
    feeType: "mensalista",
    failedLoginAttempts: 0,
    lockedUntil: null,
    isActive: true,
    userId: "22222222-2222-4222-8222-222222222222",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  };
}

describe("mapPlayer público", () => {
  it("não devolve e-mail nem userId na lista pública", () => {
    const email = "jogador@example.com";
    const pub = mapPlayer(player(email));
    const json = JSON.stringify(pub);

    expect(pub).not.toHaveProperty("email");
    expect(pub).not.toHaveProperty("phone");
    expect(pub).not.toHaveProperty("userId");
    expect(json).not.toContain(email);
    expect(json).not.toContain("39053344705");
    expect(json).not.toContain("$2a$hash-secreto");
    expect(json).not.toContain("+5511988887777");
    expect(json).not.toContain("22222222-2222-4222-8222-222222222222");
    expect(pub).toMatchObject({
      id: "11111111-1111-4111-8111-111111111111",
      nickname: "Fu",
      isActive: true,
    });
  });

  it("mantém o e-mail só no mapper do admin", () => {
    const email = "jogador@example.com";
    const admin = mapPlayerAdmin(player(email));
    expect(admin.email).toBe(email);
    expect(admin.cpfMasked).toBe("***.***.***-05");
    expect(admin).not.toHaveProperty("cpf");
    expect(admin).not.toHaveProperty("passwordHash");
    expect(JSON.stringify(admin)).not.toContain("39053344705");
    expect(admin.phone).toBe("+5511988887777");
    expect(admin.userId).toBe("22222222-2222-4222-8222-222222222222");
  });

  it("o evento ao vivo não carrega CPF, e-mail nem hash", () => {
    const row = player("jogador@example.com");
    const event = mapEvent({
      id: "e1",
      matchId: "m1",
      teamId: null,
      playerId: row.id,
      assistPlayerId: null,
      playerInId: null,
      type: "goal",
      elapsedSeconds: 10,
      description: null,
      youtubeTimestampSeconds: null,
      createdAt: row.createdAt,
      updatedAt: row.createdAt,
      player: row,
      assistPlayer: null,
      playerIn: null,
    });
    const json = JSON.stringify(event);
    expect(json).not.toContain("39053344705");
    expect(json).not.toContain("jogador@example.com");
    expect(json).not.toContain("$2a$hash-secreto");
    expect(json).not.toContain("+5511988887777");
    expect(event.player).toEqual({ id: row.id, name: row.name, nickname: row.nickname });
  });
});
