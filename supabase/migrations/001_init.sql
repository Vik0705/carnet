-- Carnet: начальная схема базы данных.
-- Выполнить один раз: Supabase → SQL Editor → New query → вставить файл целиком → Run.

-- ---------- Типы ----------
create type public.course_type  as enum ('language', 'terms');
create type public.lesson_kind  as enum ('text', 'list');
create type public.card_status  as enum ('draft', 'active', 'excluded');
create type public.grade        as enum ('bad', 'mid', 'good');
create type public.review_mode  as enum ('daily', 'few_days', 'one_go');
create type public.session_mode as enum ('daily', 'few_days', 'one_go', 'bucket');

-- ---------- Профиль и настройки (Э-7, Ф-12, Ф-20) ----------
create table public.profiles (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  theme          text not null default 'light' check (theme in ('light', 'dark')),
  bg_color       text check (bg_color ~ '^#[0-9a-fA-F]{6}$'),
  bg_image_path  text,
  review_mode    public.review_mode not null default 'daily',
  intervals      jsonb not null default '{"daily": [1, 2, 4, 8, 16], "few_days": [2, 4, 8, 16, 32]}',
  gap_bad        int not null default 50  check (gap_bad between 1 and 500),
  gap_mid        int not null default 100 check (gap_mid between 1 and 500),
  created_at     timestamptz not null default now()
);

-- Профиль создаётся автоматически при регистрации.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Курсы (Ф-2, Ф-19) ----------
create table public.courses (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 100),
  type         public.course_type not null,
  target_lang  text,
  native_lang  text,
  created_at   timestamptz not null default now(),
  check (type = 'terms' or (target_lang is not null and native_lang is not null))
);
create index on public.courses (user_id);

-- ---------- Уроки ----------
create table public.lessons (
  id           uuid primary key default gen_random_uuid(),
  course_id    uuid not null references public.courses (id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  kind         public.lesson_kind not null default 'text',
  source_text  text,
  srt_text     text,
  audio_path   text,
  created_at   timestamptz not null default now()
);
create index on public.lessons (course_id);

-- ---------- Карточки ----------
create table public.cards (
  id                  uuid primary key default gen_random_uuid(),
  course_id           uuid not null references public.courses (id) on delete cascade,
  lesson_id           uuid references public.lessons (id) on delete cascade,
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  term                text not null check (char_length(term) between 1 and 500),   -- слово или термин
  lemma               text,                                                         -- словарная форма
  article             text,
  transcription       text,
  meaning             text,                                                         -- перевод или определение
  example             text,
  word_audio_path     text,
  example_audio_path  text,
  status              public.card_status not null default 'active',
  needs_translation   boolean not null default false,
  stage               smallint not null default 1 check (stage between 1 and 5),
  due_at              date not null default current_date,
  last_grade          public.grade,
  learned_at          timestamptz,                                                  -- «Хорошо» на 5-й ступени
  created_at          timestamptz not null default now(),
  unique (course_id, lemma),                                                        -- Ф-5: без повторов в курсе
  check (status <> 'active' or (meaning is not null and char_length(meaning) > 0))
);
create index on public.cards (course_id, status, due_at);
create index on public.cards (lesson_id);

-- ---------- Слова из колоды Anki (Ф-5) ----------
create table public.known_words (
  id         uuid primary key default gen_random_uuid(),
  course_id  uuid not null references public.courses (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  lemma      text not null,
  source     text not null default 'anki',
  unique (course_id, lemma)
);

-- ---------- Занятия и журнал ответов (Ф-16, Ф-18) ----------
create table public.study_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  course_id   uuid references public.courses (id) on delete cascade,
  mode        public.session_mode not null,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz
);
create index on public.study_sessions (user_id, started_at);

create table public.reviews (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id        uuid not null references public.study_sessions (id) on delete cascade,
  card_id           uuid not null references public.cards (id) on delete cascade,
  grade             public.grade not null,
  shown_at          timestamptz not null,
  answered_at       timestamptz not null default now(),
  duration_ms       int not null check (duration_ms >= 0),
  affects_schedule  boolean not null default true
);
create index on public.reviews (user_id, answered_at);
create index on public.reviews (card_id);

-- ---------- Доступ: каждый видит только свои строки (StR-15, StR-16) ----------
alter table public.profiles       enable row level security;
alter table public.courses        enable row level security;
alter table public.lessons        enable row level security;
alter table public.cards          enable row level security;
alter table public.known_words    enable row level security;
alter table public.study_sessions enable row level security;
alter table public.reviews        enable row level security;

create function public.owns_course(c uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.courses where id = c and user_id = auth.uid());
$$;

create policy own_profile on public.profiles
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy own_courses on public.courses
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy own_lessons on public.lessons
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_course(course_id));

create policy own_cards on public.cards
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_course(course_id));

create policy own_known_words on public.known_words
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_course(course_id));

create policy own_sessions on public.study_sessions
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and (course_id is null or public.owns_course(course_id)));

create policy own_reviews on public.reviews
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ---------- Счётчики для экранов Э-2 и Э-3 ----------
create view public.course_stats with (security_invoker = true) as
select c.id as course_id,
       count(k.id)                                                   as total,
       count(k.id) filter (where k.due_at <= current_date)           as due,
       count(k.id) filter (where k.last_grade is null)               as new,
       count(k.id) filter (where k.learned_at is not null)           as learned,
       count(k.id) filter (where k.last_grade = 'bad')               as bad,
       count(k.id) filter (where k.last_grade = 'mid')               as mid,
       count(k.id) filter (where k.last_grade = 'good')              as good
from public.courses c
left join public.cards k on k.course_id = c.id and k.status = 'active'
group by c.id;

create view public.lesson_stats with (security_invoker = true) as
select l.id as lesson_id,
       count(k.id)                                         as total,
       count(k.id) filter (where k.learned_at is not null) as learned
from public.lessons l
left join public.cards k on k.lesson_id = l.id and k.status = 'active'
group by l.id;

-- ---------- Файлы: аудио и фоны, папка = id пользователя ----------
insert into storage.buckets (id, name, public)
values ('audio', 'audio', false), ('backgrounds', 'backgrounds', false)
on conflict (id) do nothing;

create policy own_files on storage.objects
  for all to authenticated
  using (bucket_id in ('audio', 'backgrounds') and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id in ('audio', 'backgrounds') and (storage.foldername(name))[1] = auth.uid()::text);
