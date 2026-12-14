-- Carnet, этап 3: перевод фразы-примера из параллельного перевода в тексте урока (Ф-6, StR-4).
-- Выполнить один раз: Supabase → SQL Editor → New query → вставить файл целиком → Run.

alter table public.cards add column if not exists example_translation text;
