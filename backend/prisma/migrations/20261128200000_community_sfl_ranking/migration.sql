-- Comunidade SFL. Somente aditiva: tabelas novas e colunas nullable em billing_charges.

ALTER TABLE "billing_charges" ADD COLUMN "waived_at" TIMESTAMP(3);
ALTER TABLE "billing_charges" ADD COLUMN "waiver_reason" TEXT;

CREATE TYPE "CommunityScoreKind" AS ENUM (
  'on_time',
  'late',
  'paid_on_time',
  'rating_vote',
  'referral',
  'help',
  'presence',
  'no_show',
  'council_bonus'
);

CREATE TYPE "CommunityReferralStatus" AS ENUM ('pending', 'approved', 'rejected');

CREATE TABLE "community_score_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "on_time_points" INTEGER NOT NULL DEFAULT 1,
    "late_points" INTEGER NOT NULL DEFAULT -1,
    "paid_on_time_points" INTEGER NOT NULL DEFAULT 2,
    "rating_vote_points" INTEGER NOT NULL DEFAULT 1,
    "rating_vote_deadline_hours" INTEGER NOT NULL DEFAULT 48,
    "referral_points" INTEGER NOT NULL DEFAULT 3,
    "help_low_points" INTEGER NOT NULL DEFAULT 1,
    "help_high_points" INTEGER NOT NULL DEFAULT 2,
    "help_cap_per_match" INTEGER NOT NULL DEFAULT 2,
    "presence_points" INTEGER NOT NULL DEFAULT 1,
    "no_show_points" INTEGER NOT NULL DEFAULT -3,
    "council_bonus_points" INTEGER NOT NULL DEFAULT 2,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "community_score_settings_pkey" PRIMARY KEY ("id")
);

INSERT INTO "community_score_settings" ("id", "updated_at")
VALUES ('default', CURRENT_TIMESTAMP);

CREATE TABLE "community_score_entries" (
    "id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "kind" "CommunityScoreKind" NOT NULL,
    "points" INTEGER NOT NULL,
    "match_id" UUID,
    "reference_key" TEXT,
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "created_by_id" UUID,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "reversed_at" TIMESTAMP(3),
    "reversed_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_score_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "community_score_entries_kind_reference_key_key"
  ON "community_score_entries"("kind", "reference_key");
CREATE INDEX "community_score_entries_player_id_occurred_at_idx"
  ON "community_score_entries"("player_id", "occurred_at");
CREATE INDEX "community_score_entries_match_id_idx"
  ON "community_score_entries"("match_id");
CREATE INDEX "community_score_entries_occurred_at_idx"
  ON "community_score_entries"("occurred_at");

ALTER TABLE "community_score_entries"
ADD CONSTRAINT "community_score_entries_player_id_fkey"
FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "community_score_entries"
ADD CONSTRAINT "community_score_entries_match_id_fkey"
FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "community_score_entries"
ADD CONSTRAINT "community_score_entries_created_by_id_fkey"
FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "community_score_entries"
ADD CONSTRAINT "community_score_entries_reversed_by_id_fkey"
FOREIGN KEY ("reversed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "community_referrals" (
    "id" UUID NOT NULL,
    "referrer_player_id" UUID NOT NULL,
    "referred_player_id" UUID,
    "referred_name" TEXT NOT NULL,
    "status" "CommunityReferralStatus" NOT NULL DEFAULT 'pending',
    "note" TEXT,
    "created_by_id" UUID,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "played_match_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_referrals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "community_referrals_status_created_at_idx"
  ON "community_referrals"("status", "created_at");
CREATE INDEX "community_referrals_referrer_player_id_idx"
  ON "community_referrals"("referrer_player_id");

ALTER TABLE "community_referrals"
ADD CONSTRAINT "community_referrals_referrer_player_id_fkey"
FOREIGN KEY ("referrer_player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "community_referrals"
ADD CONSTRAINT "community_referrals_referred_player_id_fkey"
FOREIGN KEY ("referred_player_id") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "community_referrals"
ADD CONSTRAINT "community_referrals_created_by_id_fkey"
FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "community_referrals"
ADD CONSTRAINT "community_referrals_reviewed_by_id_fkey"
FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "community_referrals"
ADD CONSTRAINT "community_referrals_played_match_id_fkey"
FOREIGN KEY ("played_match_id") REFERENCES "matches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "community_month_closes" (
    "id" UUID NOT NULL,
    "month_key" TEXT NOT NULL,
    "champion_player_id" UUID NOT NULL,
    "champion_name" TEXT NOT NULL,
    "champion_nickname" TEXT NOT NULL,
    "champion_points" INTEGER NOT NULL,
    "tie_break_points" INTEGER NOT NULL,
    "prize_month" TEXT NOT NULL,
    "billing_charge_id" UUID,
    "waived" BOOLEAN NOT NULL DEFAULT false,
    "prize_note" TEXT NOT NULL,
    "closed_by_id" UUID,
    "closed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_month_closes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "community_month_closes_month_key_key"
  ON "community_month_closes"("month_key");
CREATE UNIQUE INDEX "community_month_closes_billing_charge_id_key"
  ON "community_month_closes"("billing_charge_id");
CREATE INDEX "community_month_closes_prize_month_idx"
  ON "community_month_closes"("prize_month");

ALTER TABLE "community_month_closes"
ADD CONSTRAINT "community_month_closes_champion_player_id_fkey"
FOREIGN KEY ("champion_player_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "community_month_closes"
ADD CONSTRAINT "community_month_closes_billing_charge_id_fkey"
FOREIGN KEY ("billing_charge_id") REFERENCES "billing_charges"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "community_month_closes"
ADD CONSTRAINT "community_month_closes_closed_by_id_fkey"
FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
