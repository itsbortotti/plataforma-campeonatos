-- Portal do jogador, celular no cadastro e compra da loja.
-- Aditiva: o celular fica nulo nos jogadores que já existem. A obrigatoriedade é no app.

ALTER TABLE "players" ADD COLUMN "phone" TEXT;

CREATE UNIQUE INDEX "players_phone_key" ON "players"("phone");

ALTER TABLE "player_billings" ADD COLUMN "credit_card_token" TEXT;
ALTER TABLE "player_billings" ADD COLUMN "auto_charge_card" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "store_interests" ADD COLUMN "player_id" UUID;

CREATE INDEX "store_interests_player_id_idx" ON "store_interests"("player_id");

ALTER TABLE "store_interests"
  ADD CONSTRAINT "store_interests_player_id_fkey"
  FOREIGN KEY ("player_id") REFERENCES "players"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "player_login_codes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "phone" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_login_codes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "player_login_codes_phone_created_at_idx" ON "player_login_codes"("phone", "created_at");

CREATE TABLE "player_access_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "player_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_access_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "player_access_links_token_hash_key" ON "player_access_links"("token_hash");
CREATE INDEX "player_access_links_player_id_created_at_idx" ON "player_access_links"("player_id", "created_at");

ALTER TABLE "player_access_links"
  ADD CONSTRAINT "player_access_links_player_id_fkey"
  FOREIGN KEY ("player_id") REFERENCES "players"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "player_access_links"
  ADD CONSTRAINT "player_access_links_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TYPE "StoreOrderStatus" AS ENUM ('pending', 'paid', 'canceled');

CREATE TABLE "store_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "player_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "status" "StoreOrderStatus" NOT NULL DEFAULT 'pending',
    "value_cents" INTEGER NOT NULL,
    "billing_type" TEXT NOT NULL,
    "asaas_payment_id" TEXT,
    "invoice_url" TEXT,
    "size" TEXT,
    "custom_name" TEXT,
    "custom_number" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMP(3),

    CONSTRAINT "store_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "store_orders_asaas_payment_id_key" ON "store_orders"("asaas_payment_id");
CREATE INDEX "store_orders_player_id_created_at_idx" ON "store_orders"("player_id", "created_at");

ALTER TABLE "store_orders"
  ADD CONSTRAINT "store_orders_player_id_fkey"
  FOREIGN KEY ("player_id") REFERENCES "players"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "store_orders"
  ADD CONSTRAINT "store_orders_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "store_products"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
