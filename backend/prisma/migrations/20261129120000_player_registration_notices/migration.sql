-- Cadastro do jogador, tipo de cobrança e avisos.
-- Aditiva: quem já existe fica aprovado e mensalista. Avulso (elenco sem time) vira avulso.

CREATE TYPE "PlayerRegistrationStatus" AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE "PlayerFeeType" AS ENUM ('mensalista', 'avulso');

ALTER TABLE "players" ADD COLUMN "registration_status" "PlayerRegistrationStatus" NOT NULL DEFAULT 'approved';
ALTER TABLE "players" ADD COLUMN "fee_type" "PlayerFeeType" NOT NULL DEFAULT 'mensalista';
ALTER TABLE "players" ADD COLUMN "cpf" TEXT;
ALTER TABLE "players" ADD COLUMN "password_hash" TEXT;
ALTER TABLE "players" ADD COLUMN "failed_login_attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "players" ADD COLUMN "locked_until" TIMESTAMP(3);

UPDATE "players" SET "fee_type" = 'avulso'
WHERE "id" IN (
  SELECT "player_id" FROM "season_rosters" WHERE "team_id" IS NULL
)
AND "id" NOT IN (
  SELECT "player_id" FROM "season_rosters" WHERE "team_id" IS NOT NULL
);

UPDATE "players" SET "email" = NULL WHERE "email" IS NOT NULL AND btrim("email") = '';
UPDATE "players" SET "email" = lower(btrim("email")) WHERE "email" IS NOT NULL;

WITH ranked AS (
  SELECT "id", row_number() OVER (PARTITION BY "email" ORDER BY "created_at" ASC, "id" ASC) AS n
  FROM "players"
  WHERE "email" IS NOT NULL
)
UPDATE "players" SET "email" = NULL
WHERE "id" IN (SELECT "id" FROM ranked WHERE n > 1);

CREATE UNIQUE INDEX "players_cpf_key" ON "players"("cpf");
CREATE UNIQUE INDEX "players_email_key" ON "players"("email");
CREATE INDEX "players_registration_status_idx" ON "players"("registration_status");

CREATE TABLE "site_notices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,

    CONSTRAINT "site_notices_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "site_notices_active_expires_at_idx" ON "site_notices"("active", "expires_at");

ALTER TABLE "site_notices"
  ADD CONSTRAINT "site_notices_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
