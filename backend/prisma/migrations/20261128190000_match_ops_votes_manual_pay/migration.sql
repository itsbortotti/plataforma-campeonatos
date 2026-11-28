-- Aditiva e segura para produção.
-- Novas colunas têm default ou são opcionais. Nenhum dado existente é reescrito.
-- O valor novo do enum não é usado neste arquivo (exigência do Postgres em transação).

ALTER TYPE "MatchStatus" ADD VALUE 'cancelled';

ALTER TABLE "matches"
ADD COLUMN "has_kickoff_time" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "cancel_reason" TEXT;

ALTER TABLE "billing_charges"
ADD COLUMN "settlement_source" TEXT NOT NULL DEFAULT 'asaas',
ADD COLUMN "manual_method" TEXT,
ADD COLUMN "manual_note" TEXT;

CREATE TABLE "manual_suspensions" (
    "id" UUID NOT NULL,
    "season_id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "team_id" UUID,
    "reason" TEXT NOT NULL,
    "games" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fulfilled_at" TIMESTAMP(3),

    CONSTRAINT "manual_suspensions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "manual_suspensions_season_id_player_id_idx"
ON "manual_suspensions"("season_id", "player_id");

ALTER TABLE "manual_suspensions"
ADD CONSTRAINT "manual_suspensions_season_id_fkey"
FOREIGN KEY ("season_id") REFERENCES "seasons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "manual_suspensions"
ADD CONSTRAINT "manual_suspensions_player_id_fkey"
FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "manual_suspensions"
ADD CONSTRAINT "manual_suspensions_team_id_fkey"
FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "rating_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "voting_window_hours" INTEGER NOT NULL DEFAULT 48,
    "formula_weight_percent" INTEGER NOT NULL DEFAULT 50,
    "bola_murcha_min_minutes" INTEGER NOT NULL DEFAULT 15,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rating_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "season_voters" (
    "id" UUID NOT NULL,
    "season_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "season_voters_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "season_voters_season_id_user_id_key" ON "season_voters"("season_id", "user_id");
CREATE INDEX "season_voters_user_id_idx" ON "season_voters"("user_id");

ALTER TABLE "season_voters"
ADD CONSTRAINT "season_voters_season_id_fkey"
FOREIGN KEY ("season_id") REFERENCES "seasons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "season_voters"
ADD CONSTRAINT "season_voters_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TYPE "VotingWindowStatus" AS ENUM ('open', 'closed', 'published');

CREATE TABLE "match_voting_windows" (
    "id" UUID NOT NULL,
    "match_id" UUID NOT NULL,
    "status" "VotingWindowStatus" NOT NULL DEFAULT 'open',
    "opens_at" TIMESTAMP(3) NOT NULL,
    "closes_at" TIMESTAMP(3) NOT NULL,
    "window_hours" INTEGER NOT NULL,
    "formula_weight_percent" INTEGER NOT NULL DEFAULT 50,
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "match_voting_windows_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "match_voting_windows_match_id_key" ON "match_voting_windows"("match_id");

ALTER TABLE "match_voting_windows"
ADD CONSTRAINT "match_voting_windows_match_id_fkey"
FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "match_player_votes" (
    "id" UUID NOT NULL,
    "match_id" UUID NOT NULL,
    "voter_id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "match_player_votes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "match_player_votes_match_id_voter_id_player_id_key"
ON "match_player_votes"("match_id", "voter_id", "player_id");
CREATE INDEX "match_player_votes_match_id_idx" ON "match_player_votes"("match_id");

ALTER TABLE "match_player_votes"
ADD CONSTRAINT "match_player_votes_match_id_fkey"
FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "match_player_votes"
ADD CONSTRAINT "match_player_votes_voter_id_fkey"
FOREIGN KEY ("voter_id") REFERENCES "season_voters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "match_player_votes"
ADD CONSTRAINT "match_player_votes_player_id_fkey"
FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TYPE "MatchAwardKind" AS ENUM ('craque', 'top3', 'top5', 'bola_murcha');

CREATE TABLE "match_awards" (
    "id" UUID NOT NULL,
    "match_id" UUID NOT NULL,
    "kind" "MatchAwardKind" NOT NULL,
    "rank" INTEGER NOT NULL,
    "player_id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "rating" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_awards_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "match_awards_match_id_kind_rank_key" ON "match_awards"("match_id", "kind", "rank");
CREATE INDEX "match_awards_match_id_idx" ON "match_awards"("match_id");

ALTER TABLE "match_awards"
ADD CONSTRAINT "match_awards_match_id_fkey"
FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "match_awards"
ADD CONSTRAINT "match_awards_player_id_fkey"
FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "match_awards"
ADD CONSTRAINT "match_awards_team_id_fkey"
FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
