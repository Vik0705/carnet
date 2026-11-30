-- Carnet, этап 2: счётчики по местной дате и статистика профиля.
-- Выполнить один раз: Supabase → SQL Editor → New query → вставить файл целиком → Run.

-- Счётчики курсов на дату пользователя (а не по UTC сервера) — Э-2, Э-3.
create or replace function public.course_stats_at(p_today date)
returns table (course_id uuid, total bigint, due bigint, new bigint, learned bigint, bad bigint, mid bigint, good bigint)
language sql stable security invoker set search_path = '' as $$
  select c.id,
         count(k.id),
         count(k.id) filter (where k.due_at <= p_today),
         count(k.id) filter (where k.last_grade is null),
         count(k.id) filter (where k.learned_at is not null),
         count(k.id) filter (where k.last_grade = 'bad'),
         count(k.id) filter (where k.last_grade = 'mid'),
         count(k.id) filter (where k.last_grade = 'good')
  from public.courses c
  left join public.cards k on k.course_id = c.id and k.status = 'active'
  group by c.id;
$$;

-- Статистика профиля (Ф-18, Э-8). p_tz — часовой пояс пользователя, например 'Europe/Moscow'.
-- Время занятий — сумма времени ответов; ответ дольше 2 минут не засчитывается.
create or replace function public.user_stats(p_tz text default 'UTC')
returns json
language sql stable security invoker set search_path = '' as $$
  with
  today as (select (now() at time zone p_tz)::date as d),
  words as (
    select count(*)                                        as total,
           count(*) filter (where learned_at is not null)  as learned,
           count(*) filter (where last_grade = 'bad')      as bad,
           count(*) filter (where last_grade = 'mid')      as mid,
           count(*) filter (where last_grade = 'good')     as good
    from public.cards where status = 'active'
  ),
  answers as (
    select count(distinct session_id)                                     as sessions,
           coalesce(sum(duration_ms) filter (where duration_ms <= 120000), 0) as time_ms,
           count(*)                                                       as answers
    from public.reviews
  ),
  days as (select distinct (answered_at at time zone p_tz)::date as d from public.reviews),
  islands as (select d, d - (row_number() over (order by d))::int as grp from days),
  last_island as (
    select max(d) as last_day, count(*) as len from islands
    group by grp order by max(d) desc limit 1
  ),
  learned_by_day as (
    select (learned_at at time zone p_tz)::date as d, count(*) as n
    from public.cards where learned_at is not null and status = 'active'
    group by 1
  ),
  chart as (
    select json_agg(json_build_object('day', g.d, 'n', coalesce(l.n, 0)) order by g.d) as series
    from (select generate_series((select d from today) - 29, (select d from today), interval '1 day')::date as d) g
    left join learned_by_day l on l.d = g.d
  )
  select json_build_object(
    'total',     w.total,
    'learned',   w.learned,
    'in_progress', w.total - w.learned,
    'bad', w.bad, 'mid', w.mid, 'good', w.good,
    'sessions',  a.sessions,
    'answers',   a.answers,
    'time_ms',   a.time_ms,
    'streak',    coalesce((select case when li.last_day >= t.d - 1 then li.len else 0 end from last_island li), 0),
    'learned_by_day', ch.series
  )
  from words w, answers a, today t, chart ch;
$$;
