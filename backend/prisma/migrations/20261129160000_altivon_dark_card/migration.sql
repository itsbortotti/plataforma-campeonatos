-- Wordmark da Altivon é cinza claro sobre transparência e some no cartão branco.
-- Só esse patrocinador (id ou nome). O Prisma aplica este arquivo uma vez:
-- um "light" ou "dark" gravado pelo admin depois não é reescrito.
-- O "light" que já estiver no JSON é o padrão inicial, não uma escolha posterior,
-- e vira "dark" nesta correção. "dark" explícito permanece.
UPDATE "system_settings"
SET "sponsors_json" = (
  SELECT COALESCE(
    jsonb_agg(
      CASE
        WHEN (
          lower(elem->>'id') = 'altivon'
          OR lower(coalesce(elem->>'name', '')) LIKE '%altivon%'
        )
        AND coalesce(elem->>'cardBackground', '') IS DISTINCT FROM 'dark'
        THEN jsonb_set(elem, '{cardBackground}', '"dark"'::jsonb, true)
        ELSE elem
      END
    ),
    '[]'::jsonb
  )
  FROM jsonb_array_elements(
    CASE
      WHEN jsonb_typeof("sponsors_json") = 'array' THEN "sponsors_json"
      ELSE '[]'::jsonb
    END
  ) AS elem
)
WHERE "sponsors_json" IS NOT NULL
  AND jsonb_typeof("sponsors_json") = 'array';
