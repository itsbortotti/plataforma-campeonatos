import { describe, expect, it } from "vitest";
import {
  decideLogin,
  duplicateFieldMessage,
  REGISTRATION_TAKEN,
  hitWindow,
  LOGIN_INVALID,
  LOGIN_LOCKED,
  LOGIN_PENDING,
  loginMessage,
  maskCpf,
  monthlyChargeEligible,
  nextLock,
  passwordDigitsFromInput,
  toPublicPlayer,
  validateRegistration,
} from "./registration-rules.js";

const valid = {
  name: "Carlos Souza",
  phone: "(11) 98888-7777",
  cpf: "390.533.447-05",
  email: "Carlos@Example.com",
};

describe("cadastro do jogador", () => {
  it("aceita nome, celular, CPF e e-mail e normaliza", () => {
    const result = validateRegistration(valid);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft).toMatchObject({
      name: "Carlos Souza",
      nickname: "Carlos",
      phone: "+5511988887777",
      nationalPhone: "11988887777",
      cpf: "39053344705",
      email: "carlos@example.com",
    });
  });

  it("recusa CPF inválido, celular sem nono dígito e e-mail vazio", () => {
    expect(validateRegistration({ ...valid, cpf: "111.111.111-11" }).ok).toBe(false);
    expect(validateRegistration({ ...valid, phone: "1188887777" }).ok).toBe(false);
    expect(validateRegistration({ ...valid, email: "sem-arroba" }).ok).toBe(false);
    expect(validateRegistration({ ...valid, name: "A" }).ok).toBe(false);
  });

  it("a senha é o celular só com dígitos e DDD", () => {
    expect(passwordDigitsFromInput("(11) 98888-7777")).toBe("11988887777");
    expect(passwordDigitsFromInput("+55 11 98888-7777")).toBe("11988887777");
    expect(passwordDigitsFromInput("123")).toBeNull();
  });
});

describe("login do jogador", () => {
  it("entra quando a senha confere e o cadastro está aprovado", () => {
    expect(
      decideLogin({
        exists: true,
        active: true,
        status: "approved",
        passwordMatches: true,
        locked: false,
      }),
    ).toBe("ok");
  });

  it("pendente ou recusado com a senha certa recebe a mensagem de aprovação", () => {
    for (const status of ["pending", "rejected"] as const) {
      const decision = decideLogin({
        exists: true,
        active: true,
        status,
        passwordMatches: true,
        locked: false,
      });
      expect(decision).toBe("pending");
      expect(loginMessage("pending")).toBe(LOGIN_PENDING);
    }
  });

  it("e-mail desconhecido ou senha errada recebe erro genérico", () => {
    expect(
      decideLogin({
        exists: false,
        active: true,
        status: "approved",
        passwordMatches: false,
        locked: false,
      }),
    ).toBe("invalid");
    expect(
      decideLogin({
        exists: true,
        active: true,
        status: "pending",
        passwordMatches: false,
        locked: false,
      }),
    ).toBe("invalid");
    expect(loginMessage("invalid")).toBe(LOGIN_INVALID);
    expect(LOGIN_INVALID).not.toMatch(/pendente|cpf|telefone/i);
  });

  it("bloqueia depois de várias falhas e limita por janela", () => {
    const now = new Date("2026-11-29T12:00:00.000Z");
    expect(nextLock(3, now).lockedUntil).toBeNull();
    const locked = nextLock(4, now);
    expect(locked.attempts).toBe(5);
    expect(locked.lockedUntil?.getTime()).toBe(now.getTime() + 15 * 60 * 1000);
    expect(
      decideLogin({
        exists: true,
        active: true,
        status: "approved",
        passwordMatches: true,
        locked: true,
      }),
    ).toBe("locked");
    expect(loginMessage("locked")).toBe(LOGIN_LOCKED);

    const first = hitWindow([], now.getTime(), 2, 1000);
    const second = hitWindow(first.next, now.getTime() + 10, 2, 1000);
    const third = hitWindow(second.next, now.getTime() + 20, 2, 1000);
    expect(third.limited).toBe(true);
  });
});

describe("aprovação e cobrança", () => {
  it("só mensalista aprovado e ativo entra na mensalidade", () => {
    expect(
      monthlyChargeEligible({ isActive: true, registrationStatus: "approved", feeType: "mensalista" }),
    ).toBe(true);
    expect(
      monthlyChargeEligible({ isActive: true, registrationStatus: "approved", feeType: "avulso" }),
    ).toBe(false);
    expect(
      monthlyChargeEligible({ isActive: true, registrationStatus: "pending", feeType: "mensalista" }),
    ).toBe(false);
    expect(
      monthlyChargeEligible({ isActive: false, registrationStatus: "approved", feeType: "mensalista" }),
    ).toBe(false);
  });

  it("aponta o campo repetido só para o admin", () => {
    expect(duplicateFieldMessage("players_email_key")).toMatch(/e-mail/i);
    expect(duplicateFieldMessage("players_phone_key")).toMatch(/celular/i);
    expect(duplicateFieldMessage("players_cpf_key")).toMatch(/CPF/);
  });

  it("o autocadastro não diz qual dado já existe", () => {
    expect(REGISTRATION_TAKEN).not.toMatch(/cpf|e-mail|celular/i);
  });
});

describe("privacidade de CPF e e-mail", () => {
  it("mascara o CPF nas listas e não publica dado pessoal", () => {
    expect(maskCpf("39053344705")).toBe("***.***.***-05");
    expect(maskCpf("390.533.447-05")).toBe("***.***.***-05");
    expect(maskCpf("123")).toBeNull();

    const email = "carlos@example.com";
    const cpf = "39053344705";
    const pub = toPublicPlayer({
      id: "p1",
      name: "Carlos Souza",
      nickname: "Carlos",
      position: "MEI",
      photoUrl: null,
      isActive: true,
      email,
      cpf,
      phone: "+5511988887777",
      passwordHash: "$2a$hash",
    });
    const json = JSON.stringify(pub);
    expect(pub).not.toHaveProperty("email");
    expect(pub).not.toHaveProperty("cpf");
    expect(pub).not.toHaveProperty("phone");
    expect(pub).not.toHaveProperty("passwordHash");
    expect(json).not.toContain(email);
    expect(json).not.toContain(cpf);
    expect(json).not.toContain("11988887777");
  });
});
