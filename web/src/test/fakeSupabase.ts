// Supabase для тестов: таблицы в памяти с теми же вызовами, что использует сайт.
import { vi } from 'vitest';

type Row = Record<string, any>;
type Result = { data: any; error: { message: string; code?: string } | null; count?: number };

export const USER = 'user-1';
const TABLES = ['courses', 'lessons', 'cards', 'known_words', 'study_sessions', 'reviews', 'profiles', 'course_stats', 'lesson_stats'];

export const db: Record<string, Row[]> = {};
export const removed: string[] = []; // удалённые файлы
export const uploaded: string[] = [];
/** Ошибка для следующего обращения: ключ «таблица.действие», например «cards.insert». */
export const failNext: Record<string, { message: string; code?: string }> = {};
export const auth = { session: null as Row | null, listeners: [] as ((e: string, s: Row | null) => void)[], error: null as { message: string } | null, user: {} as Row };

let n = 0;
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function reset() {
  for (const t of TABLES) db[t] = [];
  db.profiles = [{ user_id: USER, theme: 'light', bg_color: null, bg_image_path: null, review_mode: 'daily', intervals: null, gap_bad: 50, gap_mid: 100 }];
  removed.length = uploaded.length = 0;
  for (const k of Object.keys(failNext)) delete failNext[k];
  auth.session = { user: { id: USER }, access_token: 'token' };
  auth.listeners = [];
  auth.error = null;
  auth.user = { identities: [{}] };
}

const DEFAULTS: Record<string, Row> = {
  cards: { status: 'active', stage: 1, last_grade: null, learned_at: null, lesson_id: null, article: null, transcription: null, example: null, word_audio_path: null, example_audio_path: null, needs_translation: false },
  lessons: { kind: 'list' },
};

export function add(table: string, row: Row): Row {
  n += 1;
  const full = { id: `${table}-${n}`, created_at: new Date(1700000000000 + n * 1000).toISOString(), ...DEFAULTS[table], ...(table === 'cards' ? { due_at: today() } : {}), ...row };
  db[table].push(full);
  return full;
}

function courseStats(): Row[] {
  return db.courses.map((c) => {
    const k = db.cards.filter((x) => x.course_id === c.id && x.status === 'active');
    const by = (g: string) => k.filter((x) => x.last_grade === g).length;
    return { course_id: c.id, total: k.length, due: k.filter((x) => x.due_at <= today()).length, new: k.filter((x) => !x.last_grade).length, learned: k.filter((x) => x.learned_at).length, bad: by('bad'), mid: by('mid'), good: by('good') };
  });
}
function lessonStats(): Row[] {
  return db.lessons.map((l) => {
    const k = db.cards.filter((x) => x.lesson_id === l.id && x.status === 'active');
    return { lesson_id: l.id, total: k.length, learned: k.filter((x) => x.learned_at).length };
  });
}

class Query implements PromiseLike<Result> {
  private filters: ((r: Row) => boolean)[] = [];
  private action = 'select';
  private body: any = null;
  private one = false;
  private head = false;
  private slice: [number, number] | null = null;
  private keys: string[] = [];
  constructor(private table: string) {}

  select(_f?: string, o?: { head?: boolean }) { this.head = Boolean(o?.head); return this; }
  insert(b: any) { this.action = 'insert'; this.body = b; return this; }
  upsert(b: any) { this.action = 'upsert'; this.body = b; return this; }
  update(b: any) { this.action = 'update'; this.body = b; return this; }
  delete() { this.action = 'delete'; return this; }
  eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this; }
  in(c: string, v: any[]) { this.filters.push((r) => v.includes(r[c])); return this; }
  lte(c: string, v: any) { this.filters.push((r) => r[c] <= v); return this; }
  order(c: string) { this.keys.push(c); return this; }
  range(a: number, b: number) { this.slice = [a, b]; return this; }
  limit(k: number) { this.slice = [0, k - 1]; return this; }
  single() { this.one = true; return this; }

  private run(): Result {
    const key = `${this.table}.${this.action}`;
    if (failNext[key]) {
      const error = failNext[key];
      delete failNext[key];
      return { data: null, error };
    }
    if (this.table === 'course_stats') db.course_stats = courseStats();
    if (this.table === 'lesson_stats') db.lesson_stats = lessonStats();
    const t = db[this.table];
    const hit = (r: Row) => this.filters.every((f) => f(r));
    let rows: Row[] = [];
    if (this.action === 'select') rows = t.filter(hit);
    if (this.action === 'insert' || this.action === 'upsert') {
      for (const b of Array.isArray(this.body) ? this.body : [this.body]) {
        const old = this.action === 'upsert' ? t.find((r) => (b.id ? r.id === b.id : r.course_id === b.course_id && r.lemma === b.lemma)) : undefined;
        if (old) rows.push(Object.assign(old, b));
        else if (this.table === 'cards' && b.lemma && t.some((r) => r.course_id === b.course_id && r.lemma === b.lemma)) return { data: null, error: { message: 'duplicate key', code: '23505' } };
        else rows.push(add(this.table, b));
      }
    }
    if (this.action === 'update') rows = t.filter(hit).map((r) => Object.assign(r, this.body));
    if (this.action === 'delete') {
      rows = t.filter(hit);
      db[this.table] = t.filter((r) => !hit(r));
      const ids = rows.map((r) => r.id);
      if (this.table === 'courses') for (const x of ['lessons', 'cards', 'known_words']) db[x] = db[x].filter((r) => !ids.includes(r.course_id));
      if (this.table === 'lessons') db.cards = db.cards.filter((r) => !ids.includes(r.lesson_id));
    }
    if (this.head) return { data: null, error: null, count: rows.length };
    rows = [...rows].sort((a, b) => {
      for (const k of this.keys) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1;
      return 0;
    });
    if (this.slice) rows = rows.slice(this.slice[0], this.slice[1] + 1);
    if (this.one) return rows[0] ? { data: { ...rows[0] }, error: null } : { data: null, error: { message: 'no rows', code: 'PGRST116' } };
    return { data: rows.map((r) => ({ ...r })), error: null };
  }
  then<A, B>(ok?: ((v: Result) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve().then(() => this.run()).then(ok, bad);
  }
}

const setSession = (s: Row | null) => {
  auth.session = s;
  auth.listeners.forEach((f) => f('change', s));
};

export const supabase = {
  from: (t: string) => new Query(t),
  rpc: async (name: string) => {
    const error = failNext[name];
    delete failNext[name];
    if (error) return { data: null, error };
    if (name === 'course_stats_at') return { data: courseStats(), error: null };
    const k = db.cards.filter((x) => x.status === 'active');
    const by = (g: string) => k.filter((x) => x.last_grade === g).length;
    return { data: { total: k.length, learned: 1, in_progress: k.length - 1, bad: by('bad'), mid: by('mid'), good: by('good'), sessions: 2, answers: 3, time_ms: 65000, streak: 5, learned_by_day: [{ day: '2026-12-27', n: 0 }, { day: '2026-12-28', n: 4 }] }, error: null };
  },
  storage: {
    from: (bucket: string) => ({
      remove: async (p: string[]) => { removed.push(...p.map((x) => `${bucket}/${x}`)); return { data: null, error: null }; },
      upload: async (p: string) => { const error = failNext['storage.upload'] ?? null; if (!error) uploaded.push(`${bucket}/${p}`); return { data: null, error }; },
      createSignedUrl: async (p: string) => ({ data: p === 'missing' ? null : { signedUrl: `http://files.test/${p}` }, error: null }),
      download: async (p: string) => ({ data: p === 'missing' ? null : { arrayBuffer: async () => new Uint8Array([73, 68, 51, 4]).buffer }, error: null }),
    }),
  },
  auth: {
    getSession: async () => ({ data: { session: auth.session } }),
    getUser: async () => ({ data: { user: auth.session?.user ?? null } }),
    onAuthStateChange: (f: (e: string, s: Row | null) => void) => {
      auth.listeners.push(f);
      return { data: { subscription: { unsubscribe: () => { auth.listeners = auth.listeners.filter((x) => x !== f); } } } };
    },
    signInWithPassword: async () => {
      if (auth.error) return { data: {}, error: auth.error };
      setSession({ user: { id: USER }, access_token: 'token' });
      return { data: { session: auth.session }, error: null };
    },
    signUp: async () => ({ data: { user: auth.user, session: null }, error: auth.error }),
    signOut: async () => setSession(null),
  },
};

export const module = () => ({ supabase, isConfigured: true });

/** Сервер обработки: ответы по адресу; значение-функция получает тело запроса. */
export function fakeServer(routes: Record<string, (body: any) => { status?: number; json: unknown } | 'down'>) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const r = routes[path]?.(typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body) ?? 'down';
    if (r === 'down') throw new TypeError('Failed to fetch');
    return { ok: (r.status ?? 200) < 300, status: r.status ?? 200, json: async () => r.json } as Response;
  });
  vi.stubGlobal('fetch', f);
  return f;
}
export const healthy = () => ({ json: { status: 'ok' } });
