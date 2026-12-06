-- Miniatura opcional da partida. As 12 artes da Temporada 3 (Dínamo x Tormento)
-- ficam em frontend/public/rodadas e passam a valer no deploy, sem passo no admin.
-- Só preenche quando o campo ainda está vazio. As duas R12 recebem a mesma arte.
ALTER TABLE "matches" ADD COLUMN IF NOT EXISTS "thumbnail_url" TEXT;

UPDATE "matches" AS m
SET "thumbnail_url" = '/rodadas/t3-r' || lpad(m."round"::text, 2, '0') || '.jpeg'
FROM "teams" AS h, "teams" AS a, "seasons" AS s
WHERE m."home_team_id" = h."id"
  AND m."away_team_id" = a."id"
  AND m."season_id" = s."id"
  AND m."round" BETWEEN 1 AND 12
  AND m."thumbnail_url" IS NULL
  AND s."name" ILIKE '%temporada%3%'
  AND (
    (
      (h."short_name" ILIKE 'DIN' OR h."name" ILIKE '%dínamo%' OR h."name" ILIKE '%dinamo%')
      AND (a."short_name" ILIKE 'TOR' OR a."name" ILIKE '%tormento%')
    )
    OR (
      (a."short_name" ILIKE 'DIN' OR a."name" ILIKE '%dínamo%' OR a."name" ILIKE '%dinamo%')
      AND (h."short_name" ILIKE 'TOR' OR h."name" ILIKE '%tormento%')
    )
  );
