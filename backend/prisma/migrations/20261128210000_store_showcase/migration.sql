-- Loja S.F.L. Somente aditiva: vitrine da liga e dos times, e interesses de compra.

CREATE TYPE "StoreProductKind" AS ENUM ('jersey', 'jacket', 'cap', 'bottle');

CREATE TABLE "store_products" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "team_id" UUID,
    "team_key" TEXT NOT NULL DEFAULT '',
    "kind" "StoreProductKind" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "price_from" DECIMAL(10,2),
    "external_url" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_products_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "store_interests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "product_id" UUID NOT NULL,
    "team_id" UUID,
    "buyer_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "size" TEXT,
    "custom_name" TEXT,
    "custom_number" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_interests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "store_products_team_key_kind_key" ON "store_products"("team_key", "kind");

CREATE INDEX "store_products_team_id_active_sort_order_idx" ON "store_products"("team_id", "active", "sort_order");

CREATE INDEX "store_interests_product_id_created_at_idx" ON "store_interests"("product_id", "created_at");

CREATE INDEX "store_interests_created_at_idx" ON "store_interests"("created_at");

ALTER TABLE "store_products" ADD CONSTRAINT "store_products_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "store_interests" ADD CONSTRAINT "store_interests_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "store_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "store_interests" ADD CONSTRAINT "store_interests_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;
