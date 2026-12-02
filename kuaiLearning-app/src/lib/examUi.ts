import type { ExamRun } from '../api/exams';

export const examPanel = 'rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-card)] p-5';
export const examButton = 'rounded-lg border border-[var(--color-border)] px-4 py-2 text-sm hover:bg-[var(--color-bg-subtle)] disabled:opacity-50 disabled:cursor-not-allowed';
export const examPrimary = `${examButton} bg-[var(--color-accent)] text-white hover:opacity-90`;
export const examInput = 'w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5 text-sm';
export const examKinds = ['判断', '单选', '多选', '问答'];
export const examKindsEn = ['True / false', 'Single choice', 'Multiple choice', 'Written answer'];
export const examError = (error: unknown) => error instanceof Error ? error.message : 'Request failed';
export function examModeLabel(lang: 'zh' | 'en', mode: ExamRun['mode']) {
  if (mode === 'sequential') return lang === 'zh' ? '顺序刷' : 'In order';
  if (mode === 'wrong') return lang === 'zh' ? '只刷错题' : 'Mistakes only';
  if (mode === 'review') return lang === 'zh' ? '复习薄弱题' : 'Review weak questions';
  return lang === 'zh' ? '乱序刷' : 'Shuffle';
}
