// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExamPracticePage } from './ExamPracticePage';
import { actOnExam, askExamTeacher, readExamRun } from '../api/exams';
import type { ExamRun } from '../api/exams';

vi.mock('../api/exams', () => ({ actOnExam: vi.fn(), askExamTeacher: vi.fn(), readExamRun: vi.fn() }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let container: HTMLDivElement;
let server: ExamRun;

beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear();
  server = { id: 'run', bank_id: 'bank', title: '考试', position: 0, total: 2, revision: 0, done: false,
    question: { id: 'q1', kind: 2, content: '哪些属于必要步骤？', source: '制度', source_row: 2,
      options: [{ id: 'A', text: '步骤一' }, { id: 'B', text: '步骤二' }, { id: 'C', text: '无关步骤' }] }, state: {} };
  const states = new Map<number, ExamRun['state']>();
  vi.mocked(readExamRun).mockImplementation(async () => structuredClone(server));
  vi.mocked(actOnExam).mockImplementation(async (_id, revision, payload) => {
    expect(revision).toBe(server.revision);
    if (payload.action === 'save' || payload.action === 'submit') server.state = { ...server.state, selected: payload.selected, text: payload.text, uncertain: payload.uncertain };
    if (payload.action === 'learn') server.state = { ...server.state, learning_open: true };
    if (payload.action === 'submit') server.state = { ...server.state, submitted: true, correct: server.question?.kind === 3 ? null : payload.selected?.length === 2 && payload.selected.includes('A') && payload.selected.includes('B'), feedback: { answer: server.question?.kind === 3 ? '参考内容' : ['A', 'B'], explanation: '解析哨兵' } };
    if (payload.action === 'assess') server.state = { ...server.state, assessment: payload.assessment };
    if (payload.action === 'next' || payload.action === 'skip') server = { ...server, position: 1, state: {}, question: { ...server.question!, id: 'q2', content: '第二题' } };
    if (payload.action === 'jump') {
      const target = payload.target!;
      states.set(server.position, server.state);
      server = { ...server, position: target, state: states.get(target) || {}, question: {
        ...server.question!, id: target ? 'q2' : 'q1', content: target ? '第二题' : '第一题',
      } };
    }
    server.revision++;
    return structuredClone(server);
  });
  vi.mocked(askExamTeacher).mockImplementation(async (_id, _revision, _question, _lang, mode) => {
    server = { ...server, state: { ...server.state, assistance: server.state.submitted ? server.state.assistance : 'learned', teacher_revision: (server.state.teacher_revision || 0) + 1,
      ...(mode === 'background' ? { learning_card: '## 核心概念\n先理解背景，再判断条件。\n\n```java\nfinal int count = 1;\n```' } : { teacher: [{ role: 'assistant', content: '先理解背景，再判断条件。' }] }) } };
    return structuredClone(server);
  });
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
async function render() { await act(async () => root.render(<MemoryRouter initialEntries={['/exams/practice/run']}><Routes><Route path="/exams/practice/:runId" element={<ExamPracticePage />} /></Routes></MemoryRouter>)); }
async function click(text: string) {
  const button = [...container.querySelectorAll('button')].find(item => item.textContent === text);
  expect(button).toBeDefined(); await act(async () => button!.click());
}

describe('exam practice', () => {
  it('keeps answer revelation inside the learning panel and labels wrong options', async () => {
    await render();
    expect(container.textContent).not.toContain('还是不会，直接看答案');
    const choices = container.querySelectorAll<HTMLInputElement>('input[name="answer"]');
    await act(async () => choices[2].click());
    await click('提交答案');
    expect(container.textContent).toContain('你的选择 · 错误');
    expect(container.textContent).toContain('漏选');
    expect(container.textContent).toContain('你的答案');
    expect(container.textContent).toContain('正确答案');
  });

  it('does not reveal answers early, supports multiple selections and clears drafts on next', async () => {
    await render();
    expect(container.textContent).not.toContain('解析哨兵');
    const choices = container.querySelectorAll<HTMLInputElement>('input[name="answer"]');
    await act(async () => choices[0].click()); await act(async () => choices[1].click());
    await click('提交答案');
    expect(vi.mocked(actOnExam).mock.calls.at(-1)?.[2]).toMatchObject({ selected: ['A', 'B'], action: 'submit' });
    expect(container.textContent).toContain('解析哨兵');
    await click('下一题');
    expect(container.textContent).toContain('第二题');
    expect(container.textContent).not.toContain('解析哨兵');
    expect([...container.querySelectorAll<HTMLInputElement>('input[name="answer"]')].some(item => item.checked)).toBe(false);
  });

  it('keeps selections while learning and connects the teacher to the current run', async () => {
    await render();
    await act(async () => container.querySelector<HTMLInputElement>('input[name="answer"]')!.click());
    await click('问 Feynman');
    expect(container.querySelector<HTMLInputElement>('input[name="answer"]')!.checked).toBe(true);
    expect(container.textContent).not.toContain('解析哨兵');
    expect(container.querySelector('[role="log"]')?.textContent).toContain('先理解背景');
    expect(container.querySelector('pre code')?.textContent).toContain('final int count = 1;');
    const message = container.querySelector<HTMLTextAreaElement>('#feynman-message')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(message, '这个条件怎么判断？');
      message.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('发送');
    expect(askExamTeacher).toHaveBeenLastCalledWith('run', server.revision, '这个条件怎么判断？', 'zh', 'chat');
    expect(container.textContent).toContain('先理解背景，再判断条件。');
  });

  it('advances without an answer when the learner skips', async () => {
    await render();
    expect([...container.querySelectorAll('button')].find(item => item.textContent === '提交答案')!.disabled).toBe(true);
    await click('暂时跳过');
    expect(vi.mocked(actOnExam).mock.calls.at(-1)?.[2]).toMatchObject({ selected: [], action: 'skip' });
    expect(container.textContent).toContain('第二题');
    expect(container.textContent).not.toContain('解析哨兵');
  });

  it('jumps by original question number after saving the draft and returns with the draft intact', async () => {
    server.mode = 'random';
    server.question_numbers = [17, 3];
    server.answered_positions = [];
    server.skipped_positions = [1];
    await render();
    await act(async () => container.querySelector<HTMLInputElement>('input[name="answer"]')!.click());
    await click('题号');
    expect(container.querySelector('[aria-current="step"]')?.getAttribute('aria-label')).toBe('第 17 题，未答');
    expect(container.querySelector('[aria-label="第 3 题，已跳过"]')).toBeTruthy();
    await click('3');
    expect(vi.mocked(actOnExam).mock.calls.map(([, , payload]) => payload)).toEqual([
      expect.objectContaining({ action: 'save', selected: ['A'] }), { action: 'jump', target: 1 },
    ]);
    expect(container.textContent).toContain('第二题');
    await click('上一题');
    expect(container.querySelector<HTMLInputElement>('input[name="answer"]')!.checked).toBe(true);
    expect(container.querySelector('[aria-current="step"]')?.textContent).toBe('17');
  });

  it('restores written drafts and requires self-assessment before advancing', async () => {
    server.question = { ...server.question!, kind: 3, options: [] };
    server.state = { text: '先保留记录', uncertain: false };
    await render();
    expect(container.querySelector('textarea')!.value).toBe('先保留记录');
    await click('提交答案');
    expect(container.textContent).toContain('参考内容');
    expect([...container.querySelectorAll('button')].find(item => item.textContent === '完成自评，下一题')!.disabled).toBe(true);
    expect(container.textContent).toContain('先选择上方的一项自评');
    await click('漏了一些');
    expect([...container.querySelectorAll('button')].find(item => item.textContent === '完成自评，下一题')!.disabled).toBe(false);
  });

  it('preserves the local answer on failed submission and offers server reload', async () => {
    await render();
    await act(async () => container.querySelector<HTMLInputElement>('input[name="answer"]')!.click());
    vi.mocked(actOnExam).mockRejectedValue(new Error('连接失败'));
    await click('提交答案');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('连接失败');
    expect(container.querySelector<HTMLInputElement>('input[name="answer"]')!.checked).toBe(true);
    expect(container.textContent).toContain('重新载入服务器进度');
  });

  it('allows submitting while the teacher thinks and ignores a late reply after advancing', async () => {
    let resolve!: (value: ExamRun) => void;
    vi.mocked(askExamTeacher).mockImplementation(() => new Promise(done => { resolve = done; }));
    await render();
    await click('问 Feynman');
    expect(container.textContent).toContain('Feynman 正在思考…');
    const choices = container.querySelectorAll<HTMLInputElement>('input[name="answer"]');
    await act(async () => choices[0].click());
    expect([...container.querySelectorAll('button')].find(item => item.textContent === '提交答案')!.disabled).toBe(false);
    await click('提交答案');
    const oldReply = structuredClone(server);
    oldReply.state.learning_card = '这段讲解只属于第一题';
    oldReply.state.teacher_revision = 1;
    await click('下一题');
    await act(async () => resolve(oldReply));
    expect(container.textContent).toContain('第二题');
    expect(container.textContent).not.toContain('这段讲解只属于第一题');
    expect(container.querySelector('[role="log"]')).toBeNull();
  });

  it('keeps feedback when a teacher reply arrives after submission', async () => {
    let resolve!: (value: ExamRun) => void;
    vi.mocked(askExamTeacher).mockImplementation(() => new Promise(done => { resolve = done; }));
    await render(); await click('问 Feynman');
    const choices = container.querySelectorAll<HTMLInputElement>('input[name="answer"]');
    await act(async () => choices[0].click()); await act(async () => choices[1].click());
    await click('提交答案');
    const reply = structuredClone(server); reply.state.learning_card = '返回的背景知识'; reply.state.teacher_revision = 1;
    await act(async () => resolve(reply));
    expect(container.textContent).toContain('返回的背景知识');
    expect(container.textContent).toContain('答对了');
    expect(container.textContent).toContain('解析哨兵');
    expect([...container.querySelectorAll('button')].find(item => item.textContent === '下一题')!.disabled).toBe(false);
  });

  it('shows teacher failures separately and keeps answering available', async () => {
    vi.mocked(askExamTeacher).mockRejectedValue(new Error('讲解暂不可用'));
    await render(); await click('问 Feynman');
    expect(container.textContent).toContain('讲解暂不可用');
    expect(container.textContent).not.toContain('已学过背景');
    await act(async () => container.querySelector<HTMLInputElement>('input[name="answer"]')!.click());
    expect([...container.querySelectorAll('button')].find(item => item.textContent === '提交答案')!.disabled).toBe(false);
  });
});
