-- Marca de estorno de estoque das vendas com cupom cancelado.
-- Rodar uma vez no SQL Editor do Supabase.
-- A marca vai para todos os PCs (evita devolver o estoque duas vezes).

alter table public.vendas add column if not exists estoque_estornado_em text;
