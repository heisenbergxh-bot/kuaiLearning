import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { examSections, listExamQuestions, startExam } from '../api/exams';
import type { ExamQuestionList } from '../api/exams';
import { ExamMarkdown } from '../components/ExamMarkdown';
import { useTranslation } from '../i18n/useTranslation';
import { examButton, examError, examInput, examKinds, examKindsEn, examPanel, examPrimary } from '../lib/examUi';

const pageSize = 20;

export function ExamQuestionListPage({ wrong = false }: { wrong?: boolean }) {
  const { bankId } = useParams<{ bankId: string }>();
  return bankId ? <QuestionList key={`${bankId}:${wrong}`} bankId={bankId} wrong={wrong} /> : null;
}

function QuestionList({ bankId, wrong }: { bankId: string; wrong: boolean }) {
  const { lang } = useTranslation();
  const tr = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const labels = lang === 'zh' ? examKinds : examKindsEn;
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [sections, setSections] = useState<string[]>([]);
  const [request, setRequest] = useState<{ key: string; data?: ExamQuestionList; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');

  const search = (params.get('q') || '').trim().slice(0, 200);
  const rawKind = params.get('kind') || '';
  const kind = /^[0-3]$/.test(rawKind) ? rawKind : '';
  const sheet = (params.get('sheet') || '').slice(0, 255);
  const rawPage = Number(params.get('page'));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 500) : 1;
  const filters = new URLSearchParams({ offset: String((page - 1) * pageSize), limit: String(pageSize) });
  if (search) filters.set('q', search);
  if (kind) filters.set('kind', kind);
  if (sheet) filters.set('sheet', sheet);
  if (wrong) filters.set('wrong', 'true');
  const query = filters.toString();
  const requestKey = `${query}:${attempt}`;

  useEffect(() => {
    let active = true;
    void examSections(bankId).then(value => { if (active) setSections(value); }).catch(() => {});
    return () => { active = false; };
  }, [bankId]);

  useEffect(() => {
    let active = true;
    void listExamQuestions(bankId, new URLSearchParams(query)).then(data => {
      if (active) setRequest({ key: requestKey, data });
    }).catch(reason => {
      if (active) setRequest({ key: requestKey, error: examError(reason) });
    });
    return () => { active = false; };
  }, [bankId, query, requestKey]);

  function filter(name: 'q' | 'kind' | 'sheet', value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    next.delete('page');
    setStartError('');
    setParams(next);
  }

  function goToPage(value: number) {
    const next = new URLSearchParams(params);
    if (value === 1) next.delete('page');
    else next.set('page', String(value));
    setParams(next);
  }

  async function practiceWrong() {
    if (starting) return;
    setStarting(true);
    setStartError('');
    try {
      const run = await startExam(bankId, 'wrong', kind ? Number(kind) : null, sheet || null, pageSize, search || undefined);
      navigate(`/exams/practice/${run.id}`, { state: { practiceOrigin: location.pathname + location.search } });
    } catch (reason) {
      setStartError(examError(reason));
      setAttempt(value => value + 1);
    } finally {
      setStarting(false);
    }
  }

  const current = request?.key === requestKey ? request : undefined;
  const data = current?.data;
  const lastPage = Math.max(1, Math.ceil((data?.total || 0) / pageSize));
  const answerView = (value: string | string[]) => Array.isArray(value) ? <p>{value.join('、')}</p> : <ExamMarkdown>{value}</ExamMarkdown>;

  return <div className="space-y-5 text-[var(--color-text)]">
    <Link className="text-sm text-[var(--color-accent)] hover:underline" to={wrong ? '/exams/wrong' : '/exams'}>
      ← {wrong ? tr('返回错题集', 'Back to mistakes') : tr('返回考试题库', 'Back to exam banks')}
    </Link>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold">{wrong ? tr('错题集', 'Mistakes') : tr('查看题目', 'View questions')}</h1>
        {data && <p className="mt-1 text-sm text-[var(--color-text-muted)]">{data.title} · {tr(`${data.total} 题`, `${data.total} questions`)}</p>}
      </div>
      {wrong && <button type="button" className={examPrimary} disabled={starting || !data?.total} onClick={() => void practiceWrong()}>
        {starting ? tr('正在准备…', 'Preparing…') : tr('重练错题', 'Retry mistakes')}
      </button>}
    </header>

    <div className={`${examPanel} flex flex-wrap items-end gap-3`}>
      <form key={search} className="flex min-w-0 flex-1 items-end gap-2" onSubmit={event => {
        event.preventDefault();
        filter('q', String(new FormData(event.currentTarget).get('q') || '').trim());
      }}>
        <label className="min-w-0 flex-1 text-sm">
          {tr('搜索题干', 'Search question text')}
          <input className={examInput} name="q" type="search" defaultValue={search} maxLength={200} />
        </label>
        <button className={examButton}>{tr('搜索', 'Search')}</button>
      </form>
      <label className="text-sm">
        {tr('题型', 'Question type')}
        <select className={examInput} value={kind} onChange={event => filter('kind', event.target.value)}>
          <option value="">{tr('全部题型', 'All types')}</option>
          {labels.map((label, index) => <option key={label} value={index}>{label}</option>)}
        </select>
      </label>
      {(sheet || sections.length > 1) && <label className="max-w-full text-sm">
        {tr('分卷', 'Section')}
        <select className={examInput} value={sheet} onChange={event => filter('sheet', event.target.value)}>
          <option value="">{tr('全部分卷', 'All sections')}</option>
          {sheet && !sections.includes(sheet) && <option value={sheet}>{sheet}</option>}
          {sections.map(section => <option key={section}>{section}</option>)}
        </select>
      </label>}
    </div>

    {startError && <p role="alert">{startError}</p>}
    {current?.error && <div role="alert">{current.error} <button className={examButton} onClick={() => setAttempt(value => value + 1)}>{tr('重试', 'Retry')}</button></div>}
    {!current && <p role="status">{tr('正在加载题目…', 'Loading questions…')}</p>}
    {data && !data.items.length && <p className={examPanel}>{wrong && !search && !kind && !sheet && !data.total
      ? tr('这份题库目前没有错题。', 'There are no mistakes in this bank.')
      : tr('当前条件下没有题目。', 'No questions match these filters.')}</p>}
    {data?.items.map(question => <article key={question.id} className={`${examPanel} space-y-3`}>
      <div className="flex flex-wrap gap-2 text-xs text-[var(--color-text-muted)]">
        <span className="font-medium text-[var(--color-accent)]">{labels[question.kind]}</span>
        <span>{question.source} · {tr(`原表第 ${question.source_row} 行`, `Row ${question.source_row}`)}</span>
      </div>
      <ExamMarkdown>{question.content}</ExamMarkdown>
      {question.options.length > 0 && <ul className="space-y-1">
        {question.options.map(option => <li key={option.id} className="flex items-baseline gap-2"><span className="text-sm font-semibold">{option.id}.</span><ExamMarkdown>{option.text}</ExamMarkdown></li>)}
      </ul>}
      {'my_answer' in question && <details className="rounded-xl bg-[var(--color-bg-subtle)] p-3 text-sm">
        <summary className="cursor-pointer font-medium">{tr('查看上次作答与解析', 'View your last answer and explanation')}</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div><h2 className="mb-1 font-semibold">{tr('我的上次作答', 'Your last answer')}</h2>{answerView(question.my_answer)}</div>
          <div><h2 className="mb-1 font-semibold">{tr('参考答案', 'Reference answer')}</h2>{answerView(question.answer)}</div>
        </div>
        {question.explanation && <div className="mt-3"><h2 className="font-semibold">{tr('题库解析', 'Explanation')}</h2><ExamMarkdown>{question.explanation}</ExamMarkdown></div>}
      </details>}
    </article>)}
    {data && (lastPage > 1 || page > 1) && <nav className="flex items-center justify-center gap-3" aria-label={tr('题目分页', 'Question pages')}>
      <button className={examButton} disabled={page <= 1} onClick={() => goToPage(Math.min(page - 1, lastPage))}>{tr('上一页', 'Previous')}</button>
      <span className="text-sm">{tr(`第 ${page} / ${lastPage} 页`, `Page ${page} of ${lastPage}`)}</span>
      <button className={examButton} disabled={page >= lastPage} onClick={() => goToPage(page + 1)}>{tr('下一页', 'Next')}</button>
    </nav>}
  </div>;
}
