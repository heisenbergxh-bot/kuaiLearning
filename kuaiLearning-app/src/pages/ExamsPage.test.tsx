// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ExamsPage } from './ExamsPage';
import { ExamQuestionListPage } from './ExamQuestionListPage';
import { examSections, listExamQuestions, listExams, startExam } from '../api/exams';
import type { ExamQuestion } from '../api/exams';

vi.mock('../api/exams', () => ({ examSections: vi.fn(), listExamQuestions: vi.fn(), listExams: vi.fn(), startExam: vi.fn() }));
vi.mock('../components/ExamMarkdown', () => ({ ExamMarkdown: ({ children }: { children: string }) => <p>{children}</p> }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root; let container: HTMLDivElement;
beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear();
  vi.mocked(listExams).mockResolvedValue({ can_manage: false, items: [{ id: 'bank', title: 'Java 规范', status: 'published', count: 17, answered: 4, review: 2, wrong: 1, independent: 2, resume_id: 'old-run', can_practice: true, error_count: 0 }] });
  vi.mocked(examSections).mockResolvedValue(['Java 基础']);
  vi.mocked(startExam).mockRejectedValue(new Error('演示错误'));
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
async function click(text: string) { const button = [...container.querySelectorAll('button')].find(item => item.textContent === text); expect(button).toBeDefined(); await act(async () => button!.click()); }
async function render() { await act(async () => root.render(<MemoryRouter><ExamsPage /></MemoryRouter>)); }

it('separates resume, new practice, and review, and opens settings in a dialog', async () => {
  await render();
  expect(container.textContent).toContain('继续上次');
  expect(container.querySelector('a[href="/exams/banks/bank/questions"]')?.textContent).toBe('查看题目');
  await click('开始新一组');
  expect(container.querySelector('[role="dialog"]')?.textContent).toContain('Java 规范');
  await click('开始练习');
  expect(startExam).toHaveBeenLastCalledWith('bank', 'all', null, null, 20);
  await click('关闭');
  await click('复习薄弱题（2）');
  await click('开始复习');
  expect(startExam).toHaveBeenLastCalledWith('bank', 'review', null, null, 20);
});

it('shows options in the catalog and comparison details only in the mistakes view', async () => {
  const question: ExamQuestion = {
    id: 'question', content: 'Java final 的含义是什么？', kind: 1,
    options: [{ id: 'A', text: '不能重新赋值' }], source: '基础', source_row: 2,
  };
  vi.mocked(listExamQuestions).mockImplementation(async (_id, filters) => ({
    title: 'Java 规范', total: 1, items: filters.has('wrong')
      ? [{ ...question, answer: ['A'], my_answer: ['B'], assessment: null, explanation: '解释原有错误' }]
      : [question],
  }));
  await act(async () => root.render(<MemoryRouter initialEntries={['/exams/banks/bank/questions']}><Routes>
    <Route path="/exams/banks/:bankId/questions" element={<ExamQuestionListPage />} />
  </Routes></MemoryRouter>));
  expect(container.textContent).toContain('不能重新赋值');
  expect(container.querySelector('details')).toBeNull();
  await act(async () => root.render(<MemoryRouter key="wrong" initialEntries={['/exams/wrong/bank?kind=1&q=Java']}><Routes>
    <Route path="/exams/wrong/:bankId" element={<ExamQuestionListPage wrong />} />
  </Routes></MemoryRouter>));
  expect(container.querySelector('summary')?.textContent).toBe('查看上次作答与解析');
  expect(container.querySelector('details')?.textContent).toContain('解释原有错误');
  await click('重练错题');
  expect(startExam).toHaveBeenLastCalledWith('bank', 'wrong', 1, null, 20, 'Java');
});

it('closes settings with Escape and preserves the bank list', async () => {
  await render(); await click('开始新一组');
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(container.textContent).toContain('Java 规范');
});
