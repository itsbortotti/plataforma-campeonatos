-- Uma mensalidade por jogador e mês, com estado explícito.
-- Cobrança extra no Asaas fica na lista de reconciliação. Não é apagada aqui.

CREATE TYPE "month_charge_state" AS ENUM ('pending', 'paid', 'waived', 'canceled');

ALTER TABLE "billing_charges"
  ADD COLUMN "month_state" "month_charge_state",
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;

DELETE FROM "billing_charges"
WHERE "id" IN (
  SELECT "id" FROM (
    SELECT
      "id",
      row_number() OVER (
        PARTITION BY "player_billing_id", "reference_month"
        ORDER BY
          CASE
            WHEN "status" IN ('received', 'confirmed') THEN 0
            WHEN "waived_at" IS NOT NULL THEN 1
            WHEN "status" IN ('pending', 'overdue') THEN 2
            ELSE 3
          END,
          "updated_at" DESC
      ) AS rn
    FROM "billing_charges"
    WHERE "kind" = 'subscription' AND "reference_month" IS NOT NULL
  ) ranked
  WHERE rn > 1
);

UPDATE "billing_charges"
SET "month_state" = CASE
  WHEN "status" IN ('received', 'confirmed') THEN 'paid'::"month_charge_state"
  WHEN "waived_at" IS NOT NULL THEN 'waived'::"month_charge_state"
  WHEN "status" IN ('canceled', 'refunded') THEN 'canceled'::"month_charge_state"
  ELSE 'pending'::"month_charge_state"
END
WHERE "kind" = 'subscription' AND "reference_month" IS NOT NULL;

DROP INDEX IF EXISTS "billing_charges_one_live_subscription_month";

CREATE UNIQUE INDEX "billing_charges_one_subscription_month"
ON "billing_charges" ("player_billing_id", "reference_month")
WHERE "kind" = 'subscription' AND "reference_month" IS NOT NULL;

CREATE TABLE "billing_orphan_payments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "asaas_payment_id" TEXT NOT NULL,
  "player_id" UUID,
  "reference_month" TEXT,
  "status" TEXT,
  "note" TEXT NOT NULL,
  "resolved_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_orphan_payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "billing_orphan_payments_asaas_payment_id_key"
ON "billing_orphan_payments"("asaas_payment_id");

CREATE INDEX "billing_orphan_payments_reference_month_resolved_at_idx"
ON "billing_orphan_payments"("reference_month", "resolved_at");

ALTER TABLE "billing_orphan_payments"
  ADD CONSTRAINT "billing_orphan_payments_player_id_fkey"
  FOREIGN KEY ("player_id") REFERENCES "players"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
