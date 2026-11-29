-- Une pontuações repetidas. Não altera a coluna de pontos, então o ranking fica igual.
-- Idempotente: rodar de novo não move o que já está na entrada que ficou.

UPDATE "community_tasks"
SET
  "name" = 'Ajudar com o material',
  "detail" = 'Bola, bolsas, água, uniformes e guardar o material. Uma marca por jogo. Capitão ou admin marca. Os pontos vêm da configuração.',
  "sort_order" = 10,
  "active" = true,
  "updated_at" = CURRENT_TIMESTAMP
WHERE "code" = 'store_gear';

UPDATE "community_tasks"
SET "sort_order" = 20, "updated_at" = CURRENT_TIMESTAMP
WHERE "code" = 'live_stats';

UPDATE "community_tasks"
SET "sort_order" = 30, "updated_at" = CURRENT_TIMESTAMP
WHERE "code" = 'paying_guest';

UPDATE "community_tasks"
SET "sort_order" = 40, "updated_at" = CURRENT_TIMESTAMP
WHERE "code" = 'sponsor';

UPDATE "community_tasks"
SET "active" = false, "updated_at" = CURRENT_TIMESTAMP
WHERE "code" IN ('fetch_ball', 'carry_bags', 'uniforms', 'water');

UPDATE "community_score_entries" AS entry
SET "task_id" = survivor."id"
FROM "community_tasks" AS old_task, "community_tasks" AS survivor
WHERE entry."task_id" = old_task."id"
  AND old_task."code" IN ('fetch_ball', 'carry_bags', 'uniforms', 'water')
  AND survivor."code" = 'store_gear'
  AND entry."task_id" IS DISTINCT FROM survivor."id";

UPDATE "community_score_entries" AS entry
SET "kind" = 'task', "task_id" = survivor."id"
FROM "community_tasks" AS survivor
WHERE entry."kind" = 'help'
  AND survivor."code" = 'store_gear';

UPDATE "community_score_entries" AS entry
SET "kind" = 'task', "task_id" = survivor."id"
FROM "community_tasks" AS survivor
WHERE entry."kind" = 'referral'
  AND survivor."code" = 'paying_guest';
