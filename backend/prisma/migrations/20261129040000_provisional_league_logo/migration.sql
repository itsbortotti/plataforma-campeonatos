-- Marca provisória do Campeonato S.F.L.
-- Só troca os caminhos padrão da liga. Escudos de time ficam como estão.

UPDATE competitions
SET logo_url = '/brand/campeonato-sfl.png'
WHERE logo_url IN (
  '/images/competitions/sfl.png',
  '/images/logo.png',
  '/images/system-logo.svg'
);

UPDATE competitions
SET logo_url = '/brand/campeonato-sfl.png'
WHERE slug = 'sfl'
  AND (logo_url IS NULL OR btrim(logo_url) = '');

UPDATE system_settings
SET logo_url = '/brand/campeonato-sfl.png'
WHERE logo_url IN (
  '/images/competitions/sfl.png',
  '/images/logo.png',
  '/images/system-logo.svg'
);
