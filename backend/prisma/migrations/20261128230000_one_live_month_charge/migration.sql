-- Uma mensalidade viva por jogador e mês.
-- Cancelada ou estornada não ocupa a vaga, para uma nova cobrança poder nascer.

CREATE UNIQUE INDEX "billing_charges_one_live_subscription_month"
ON "billing_charges" ("player_billing_id", "kind", "reference_month")
WHERE "status" NOT IN ('canceled', 'refunded')
  AND "reference_month" IS NOT NULL
  AND "kind" = 'subscription';
