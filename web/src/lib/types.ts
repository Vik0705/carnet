export type CourseType = 'language' | 'terms';
export type Grade = 'bad' | 'mid' | 'good';

export interface Course {
  id: string;
  title: string;
  type: CourseType;
  target_lang: string | null;
  native_lang: string | null;
  created_at: string;
}

export interface CourseStats {
  course_id: string;
  total: number;
  due: number;
  new: number;
  learned: number;
  bad: number;
  mid: number;
  good: number;
}

export interface Lesson {
  id: string;
  course_id: string;
  title: string;
  kind: 'text' | 'list';
  created_at: string;
}

export interface LessonStats {
  lesson_id: string;
  total: number;
  learned: number;
}

export interface Card {
  id: string;
  course_id: string;
  lesson_id: string | null;
  term: string;
  lemma: string | null;
  article: string | null;
  transcription: string | null;
  meaning: string | null;
  example: string | null;
  example_translation?: string | null;
  needs_translation?: boolean;
  word_audio_path?: string | null;
  example_audio_path?: string | null;
  status: 'draft' | 'active' | 'excluded';
  stage: number;
  due_at: string;
  last_grade: Grade | null;
  learned_at: string | null;
}

export const EMPTY_STATS = { total: 0, due: 0, new: 0, learned: 0, bad: 0, mid: 0, good: 0 };
