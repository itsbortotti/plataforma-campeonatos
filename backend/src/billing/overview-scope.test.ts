import { describe, expect, it } from "vitest";
import { billingOverviewPlayerWhere } from "./overview-scope.js";

describe("visão da mensalidade", () => {
  it("inclui o mensalista aprovado e quem já tem cobrança no mês", () => {
    expect(billingOverviewPlayerWhere("2026-11")).toEqual({
      OR: [
        { isActive: true, registrationStatus: "approved", feeType: "mensalista" },
        { billing: { charges: { some: { referenceMonth: "2026-11" } } } },
      ],
    });
  });
});
