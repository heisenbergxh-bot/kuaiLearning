import { requestJson, requestNoContent } from './http';

const root = '/api/v1/exams';
export interface ExamBank {
  id: string; title: string; status: 'draft' | 'published'; count: number;
  answered: number; review: number; independent: number; wrong: number;
  resume_id: string | null; can_practice: boolean; error_count: number;
  has_practice?: boolean;
}
export interface ExamQuestion {
  id: string; kind: 0 | 1 | 2 | 3; content: string;
  options: { id: string; text: string }[]; source: string; source_row: number;
  number?: number;
}
export interface Feedback { answer: string[] | string; explanation: string }
export interface ExamWrongQuestion extends ExamQuestion, Feedback {
  my_answer: string[] | string;
  assessment: 'partial' | 'again' | null;
}
export interface ExamQuestionList {
  title: string;
  items: (ExamQuestion | ExamWrongQuestion)[];
  total: number;
}
export interface ExamPreview {
  title: string; status: string; filename: string; count: number;
  errors: { sheet: string; row: number; message: string }[];
  items: (ExamQuestion & Feedback)[];
}
export interface ExamRun {
  id: string; bank_id: string; title: string; position: number; total: number;
  revision: number; done: boolean; question: ExamQuestion | null;
  answered?: number; skipped?: number;
  continuous?: boolean; bank_answered?: number; bank_total?: number; wrong_count?: number;
  can_advance?: boolean;
  mode?: ExamPracticeMode | 'all' | 'review';
  question_numbers?: number[];
  answered_positions?: number[];
  skipped_positions?: number[];
  wrong_positions?: number[];
  remaining?: number;
  state: {
    selected?: string[]; text?: string; uncertain?: boolean; submitted?: boolean;
    correct?: boolean | null; assistance?: 'none' | 'learned' | 'revealed';
    feedback?: Feedback; assessment?: 'mastered' | 'partial' | 'again' | null;
    learning_open?: boolean; teacher?: { role: string; content: string }[];
    learning_card?: string; teacher_revision?: number;
    retaking?: boolean;
  };
}
export interface ExamDraft { selected: string[]; text: string; uncertain: boolean }
export type ExamPracticeMode = 'sequential' | 'random' | 'wrong';
export interface ExamAction extends Partial<ExamDraft> {
  action: 'save' | 'submit' | 'learn' | 'reveal' | 'assess' | 'next' | 'skip' | 'jump' | 'retry_skipped' | 'change_mode' | 'redo';
  assessment?: 'mastered' | 'partial' | 'again';
  target?: number;
  mode?: ExamPracticeMode;
}
export const listExams = () => requestJson<{ can_manage: boolean; items: ExamBank[] }>(root, { cache: 'no-store' });
export function importExam(file: File, title: string) {
  const body = new FormData(); body.append('file', file); body.append('title', title);
  // FormData must retain the browser-generated multipart boundary.
  return requestJson<{ id: string }>(`${root}/import`, { method: 'POST', body });
}
export const previewExam = (id: string, offset = 0) => requestJson<ExamPreview>(`${root}/${id}/preview?offset=${offset}`, { cache: 'no-store' });
export const publishExam = (id: string, audience: string[]) => requestJson(`${root}/${id}/publish`, { method: 'POST', body: JSON.stringify({ audience }) });
export const deleteExamDraft = (id: string) => requestNoContent(`${root}/${id}`, { method: 'DELETE' });
export const examSections = (id: string) => requestJson<string[]>(`${root}/${id}/sections`);
export const listExamQuestions = (id: string, filters: URLSearchParams) => requestJson<ExamQuestionList>(`${root}/${id}/questions?${filters}`, { cache: 'no-store' });
export const openExamPractice = (id: string, mode?: ExamPracticeMode) => requestJson<{ id: string }>(`${root}/${id}/practice`, { method: 'POST', body: JSON.stringify({ mode }) });
export const readExamRun = (id: string) => requestJson<ExamRun>(`${root}/runs/${id}`, { cache: 'no-store' });
export const actOnExam = (id: string, revision: number, payload: ExamAction) => requestJson<ExamRun>(`${root}/runs/${id}/action`, { method: 'POST', body: JSON.stringify({ revision, ...payload }) });
export const askExamTeacher = (id: string, revision: number, question: string, language: 'zh' | 'en', mode: 'background' | 'chat' = 'chat') => requestJson<ExamRun>(`${root}/runs/${id}/teacher`, { method: 'POST', body: JSON.stringify({ revision, question, language, mode }) });
