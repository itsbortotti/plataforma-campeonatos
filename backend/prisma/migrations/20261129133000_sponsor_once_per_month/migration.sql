-- Patrocinador é uma marca por jogador no mês. O texto da tabela acompanha a regra.
-- Não mexe em pontos que o admin já configurou.

UPDATE "community_tasks"
SET
  "detail" = 'A maior pontuação da Comunidade, uma vez por jogador no mês. Pode ser marcada num jogo ou num lançamento avulso, com o nome do patrocinador. Marcar de novo no mesmo mês atualiza a mesma marca. Os pontos vêm da configuração.',
  "updated_at" = CURRENT_TIMESTAMP
WHERE "code" = 'sponsor';
