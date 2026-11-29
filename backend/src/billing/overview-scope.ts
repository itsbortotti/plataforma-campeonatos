/**
 * Quem aparece na mensalidade do mês.
 * A geração só cria cobrança para mensalista aprovado.
 * Quem já tem fatura neste mês continua na lista, mesmo avulso ou pendente,
 * para a baixa e a isenção não sumirem.
 */
export function billingOverviewPlayerWhere(month: string) {
  return {
    OR: [
      {
        isActive: true,
        registrationStatus: "approved" as const,
        feeType: "mensalista" as const,
      },
      {
        billing: { charges: { some: { referenceMonth: month } } },
      },
    ],
  };
}
