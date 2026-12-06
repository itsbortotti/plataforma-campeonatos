-- A leitura não recoloca mais patrocinadores padrão apagados.
-- Tira o WSBC da lista salva e inclui Pelo Nobre Pet Spa
-- imediatamente depois de Sr. e Sra. Docinho.
-- Lista vazia, ou que só tinha o WSBC, permanece vazia: o app grava
-- o conjunto padrão na primeira leitura.
-- Idempotente: não duplica o Pelo Nobre se o id ou o nome já estiver na lista.
DO $$
DECLARE
  rec record;
  elem jsonb;
  kept jsonb;
  result jsonb;
  pelo jsonb := jsonb_build_object(
    'id', 'pelo-nobre',
    'name', 'Pelo Nobre Pet Spa',
    'imageUrl', '/patrocinadores/pelo-nobre.jpeg',
    'linkUrl', NULL,
    'cardBackground', 'dark'
  );
  ord int;
  docinho_ord int;
  has_pelo boolean;
  has_any boolean;
  sponsor_id text;
  sponsor_name text;
BEGIN
  FOR rec IN
    SELECT "id", "sponsors_json"
    FROM "system_settings"
    WHERE jsonb_typeof("sponsors_json") = 'array'
  LOOP
    kept := '[]'::jsonb;
    ord := 0;
    docinho_ord := NULL;
    has_pelo := false;
    has_any := false;

    FOR elem IN
      SELECT value FROM jsonb_array_elements(rec.sponsors_json)
    LOOP
      sponsor_id := lower(btrim(coalesce(elem->>'id', '')));
      sponsor_name := lower(btrim(coalesce(elem->>'name', '')));
      IF sponsor_id = 'wsbc' OR sponsor_name = 'wsbc' THEN
        CONTINUE;
      END IF;

      ord := ord + 1;
      has_any := true;
      IF sponsor_id = 'pelo-nobre' OR sponsor_name LIKE '%pelo nobre%' THEN
        has_pelo := true;
      END IF;
      IF docinho_ord IS NULL
         AND (sponsor_id = 'docinho' OR sponsor_name LIKE '%docinho%') THEN
        docinho_ord := ord;
      END IF;
      kept := kept || jsonb_build_array(elem);
    END LOOP;

    IF has_any AND NOT has_pelo THEN
      result := '[]'::jsonb;
      ord := 0;
      FOR elem IN
        SELECT value FROM jsonb_array_elements(kept)
      LOOP
        ord := ord + 1;
        IF docinho_ord IS NULL AND ord = 1 THEN
          result := result || jsonb_build_array(pelo);
        END IF;
        result := result || jsonb_build_array(elem);
        IF docinho_ord IS NOT NULL AND ord = docinho_ord THEN
          result := result || jsonb_build_array(pelo);
        END IF;
      END LOOP;
    ELSE
      result := kept;
    END IF;

    UPDATE "system_settings"
    SET "sponsors_json" = result
    WHERE "id" = rec.id;
  END LOOP;
END $$;
