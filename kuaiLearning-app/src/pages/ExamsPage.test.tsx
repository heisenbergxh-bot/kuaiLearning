// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { ExamsPage } from './ExamsPage';
import { ExamPracticeEntry } from './ExamPracticePage';
import { listExams, openExamPractice } from '../api/exams';

vi.mock('../api/exams', () => ({ listExams: vi.fn(), openExamPractice: vi.fn() }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it('shows one shared practice link per practiced bank', async () => {
  const bank = { title: 'Java 规范', status: 'published' as const, count: 17, answered: 4, review: 2, wrong: 1,
    independent: 2, resume_id: 'legacy-run', has_practice: true, can_practice: true, error_count: 0 };
  vi.mocked(listExams).mockResolvedValue({ can_manage: false, items: [
    { ...bank, id: 'java' },
    { ...bank, id: 'unused', title: '未开始题库', has_practice: false, answered: 0 },
  ] });
  vi.mocked(openExamPractice).mockResolvedValue({ id: 'shared' });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={['/exams/history']}><Routes>
      <Route path="/exams/history" element={<ExamsPage history />} />
      <Route path="/exams/banks/:bankId/practice" element={<ExamPracticeEntry />} />
      <Route path="/exams/practice/shared" element={<p>共用练习</p>} />
    </Routes></MemoryRouter>));
    expect(container.querySelectorAll('li')).toHaveLength(1);
    expect(container.textContent).toContain('已做 4 / 17');
    const link = container.querySelector<HTMLAnchorElement>('a[href="/exams/banks/java/practice"]')!;
    expect(link.textContent).toBe('继续练习');
    await act(async () => link.click());
    expect(openExamPractice).toHaveBeenCalledWith('java');
    expect(container.textContent).toBe('共用练习');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
