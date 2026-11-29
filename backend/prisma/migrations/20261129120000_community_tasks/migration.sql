-- Tarefas da Comunidade SFL. Aditiva: não altera lançamentos já feitos
-- nem o fechamento do mês.

ALTER TYPE "CommunityScoreKind" ADD VALUE IF NOT EXISTS 'task';

CREATE TYPE "CommunityTaskScope" AS ENUM ('match', 'month');

CREATE TABLE "community_tasks" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "requires_note" BOOLEAN NOT NULL DEFAULT false,
    "scope" "CommunityTaskScope" NOT NULL DEFAULT 'match',
    "detail" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_tasks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "community_tasks_code_key" ON "community_tasks"("code");
CREATE INDEX "community_tasks_active_sort_order_idx" ON "community_tasks"("active", "sort_order");

ALTER TABLE "community_score_entries" ADD COLUMN "task_id" UUID;

CREATE INDEX "community_score_entries_task_id_idx" ON "community_score_entries"("task_id");

ALTER TABLE "community_score_entries"
ADD CONSTRAINT "community_score_entries_task_id_fkey"
FOREIGN KEY ("task_id") REFERENCES "community_tasks"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "community_tasks" (
    "id", "code", "name", "points", "active", "sort_order", "requires_note", "scope", "detail", "updated_at"
) VALUES
(
    '11111111-1111-4111-8111-111111111101',
    'fetch_ball',
    'Buscar a bola',
    2,
    true,
    10,
    false,
    'match',
    'Levar a bola até o jogo. Tarefa do jogo. Capitão ou admin marca e desmarca na rodada. Os pontos vêm da configuração, não da marcação.',
    CURRENT_TIMESTAMP
),
(
    '11111111-1111-4111-8111-111111111102',
    'carry_bags',
    'Descer e subir as bolsas',
    2,
    true,
    20,
    false,
    'match',
    'Descer as bolsas antes do jogo e subir depois. Tarefa do jogo. Capitão ou admin marca e desmarca na rodada. Os pontos vêm da configuração, não da marcação.',
    CURRENT_TIMESTAMP
),
(
    '11111111-1111-4111-8111-111111111103',
    'uniforms',
    'Ajudar o capitão com os uniformes',
    2,
    true,
    30,
    false,
    'match',
    'Ajudar o capitão com os uniformes do time. Tarefa do jogo. Capitão ou admin marca e desmarca na rodada. Os pontos vêm da configuração, não da marcação.',
    CURRENT_TIMESTAMP
),
(
    '11111111-1111-4111-8111-111111111104',
    'water',
    'Encher e repor a água',
    2,
    true,
    40,
    false,
    'match',
    'Encher e repor a água durante o jogo. Tarefa do jogo. Capitão ou admin marca e desmarca na rodada. Os pontos vêm da configuração, não da marcação.',
    CURRENT_TIMESTAMP
),
(
    '11111111-1111-4111-8111-111111111105',
    'store_gear',
    'Guardar o material',
    2,
    true,
    50,
    false,
    'match',
    'Guardar o material ao final do jogo. Tarefa do jogo. Capitão ou admin marca e desmarca na rodada. Os pontos vêm da configuração, não da marcação.',
    CURRENT_TIMESTAMP
),
(
    '11111111-1111-4111-8111-111111111106',
    'live_stats',
    'Marcar as estatísticas ao vivo no app',
    2,
    true,
    60,
    false,
    'match',
    'Marcar as estatísticas ao vivo no aplicativo. Tarefa do jogo. Capitão ou admin marca e desmarca na rodada. Os pontos vêm da configuração, não da marcação.',
    CURRENT_TIMESTAMP
),
(
    '11111111-1111-4111-8111-111111111107',
    'paying_guest',
    'Trazer um avulso pagante',
    6,
    true,
    70,
    true,
    'match',
    'Pontuação alta por trazer um avulso que pagou. Anote o nome na marcação do jogo. Os pontos vêm da configuração.',
    CURRENT_TIMESTAMP
),
(
    '11111111-1111-4111-8111-111111111108',
    'sponsor',
    'Trazer patrocinador',
    12,
    true,
    80,
    true,
    'month',
    'A maior pontuação da Comunidade. Pode ser marcada no jogo ou em um lançamento avulso do mês, com o nome do patrocinador. Os pontos vêm da configuração.',
    CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO NOTHING;
