-- Isenção continua ocupando o mês mesmo depois que o Asaas cancela a fatura.
-- Sem isso, o webhook marca a linha como canceled e a geração abre outra cobrança.

DROP INDEX IF EXISTS "billing_charges_one_live_subscription_month";

CREATE UNIQUE INDEX "billing_charges_one_live_subscription_month"
ON "billing_charges" ("player_billing_id", "kind", "reference_month")
WHERE "reference_month" IS NOT NULL
  AND "kind" = 'subscription'
  AND ("waived_at" IS NOT NULL OR "status" NOT IN ('canceled', 'refunded'));
