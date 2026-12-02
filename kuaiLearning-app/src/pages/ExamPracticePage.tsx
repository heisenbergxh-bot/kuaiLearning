import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from '../i18n/useTranslation';
import { openExamPractice } from '../api/exams';
import type { ExamPracticeMode } from '../api/exams';
import { useExamPractice } from '../lib/useExamPractice';
import { examButton, examError, examInput, examKinds, examKindsEn, examModeLabel, examPanel, examPrimary } from '../lib/examUi';
import { ExamLearningPanel } from '../components/ExamLearningPanel';
import { ExamMarkdown } from '../components/ExamMarkdown';
import { ExamQuestionNavigator } from '../components/ExamQuestionNavigator';
import { AppIcon } from '../components/AppIcon';
import { isWrongQuestionsPath } from '../lib/sectionNavigation';

const practiceModes = ['sequential', 'random', 'wrong'] as const;

export function ExamPracticeEntry() {
  const { bankId } = useParams<{ bankId: string }>();
  const { state } = useLocation();
  const { lang } = useTranslation();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!bankId) return;
    let active = true;
    setError('');
    void openExamPractice(bankId).then(run => {
      if (active) navigate(`/exams/practice/${run.id}`, { replace: true, state });
    }).catch(reason => {
      if (active) setError(examError(reason));
    });
    return () => { active = false; };
  }, [bankId, navigate, retry, state]);
  if (error) return <div role="alert">{error}{' '}
    <button type="button" className={examButton} onClick={() => setRetry(count => count + 1)}>{lang === 'zh' ? '重试' : 'Retry'}</button>
  </div>;
  return <p role="status">{lang === 'zh' ? '正在打开练习…' : 'Opening practice…'}</p>;
}

export function ExamPracticePage() {
  const { runId } = useParams<{ runId: string }>();
  return <PracticeEditor key={runId} runId={runId!} />;
}

function PracticeEditor({ runId }: { runId: string }) {
  const { lang } = useTranslation();
  const tr = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const navigate = useNavigate();
  const { state: locationState } = useLocation();
  const origin: unknown = locationState?.practiceOrigin;
  const fromWrong = typeof origin === 'string' && isWrongQuestionsPath(origin);
  const exitPath = fromWrong || origin === '/exams/history' ? origin : '/exams';
  const { run, draft, edit, error, reload, action, actionBusy, saveStatus, teacherBusy, teacherError, askTeacher, helpOpen, openHelp, closeHelp, leave } = useExamPractice(runId, lang);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const navigatorButton = useRef<HTMLButtonElement>(null);
  const answerArea = useRef<HTMLElement>(null);
  const feedbackArea = useRef<HTMLDivElement>(null);
  const questionId = run?.question?.id;
  useEffect(() => {
    if (questionId) top.current?.scrollIntoView?.({ block: 'start' });
  }, [questionId]);
  if (!run) return <div role="status">{error || tr('正在恢复练习…', 'Restoring practice…')} {error && <button className={examButton} onClick={() => void reload()}>{tr('重试', 'Retry')}</button>}</div>;
  const { question, state } = run;
  const feedback = state.feedback;
  const selected = state.submitted ? state.selected || [] : draft.selected;
  const answers = Array.isArray(feedback?.answer) ? feedback.answer : [];
  const missed = answers.filter(id => !selected.includes(id));
  const wrong = selected.filter(id => !answers.includes(id));
  const result = state.correct ? tr('答对了', 'Correct') : wrong.length === 0 && missed.length ? tr(`漏选了 ${missed.join('、')}`, `Missing ${missed.join(', ')}`) : tr('这题答错了', 'Incorrect');
  const backToAnswer = () => { closeHelp(); answerArea.current?.querySelector<HTMLElement>('textarea, input')?.focus({ preventScroll: true }); };
  const showAnswer = () => { void action({ action: 'reveal' }).then(ok => { if (ok) { closeHelp(); feedbackArea.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }); } }); };
  const atEnd = run.can_advance === false || (run.position + 1 === run.total && !run.remaining);
  const primaryDisabled = actionBusy || (!state.submitted && (question?.kind === 3 ? !draft.text.trim() : !draft.selected.length)) || (state.submitted && ((question?.kind === 3 && !state.assessment) || (run.continuous && atEnd)));
  let nextLabel = tr('下一题', 'Next question');
  if (run.position + 1 === run.total) {
    nextLabel = run.remaining ? tr('继续未完成题', 'Continue unfinished questions') : run.continuous ? tr('已到最后一题', 'Last question') : tr('完成本组', 'Finish set');
  }
  if (run.can_advance === false) nextLabel = tr('已到最后一道错题', 'Last mistake');
  const number = question?.number ?? run.question_numbers?.[run.position] ?? run.position + 1;
  const answered = run.answered ?? run.position;
  const progress = run.bank_answered ?? answered;
  const bankTotal = run.bank_total ?? run.total;
  const closeNavigator = () => { setNavigatorOpen(false); navigatorButton.current?.focus({ preventScroll: true }); };
  const jump = (target: number) => { void action({ action: 'jump', target }); };
  const exitLabel = tr('保存并退出', 'Save and exit');
  const statusText = { saved: tr('已保存', 'Saved'), saving: tr('正在保存…', 'Saving…'), dirty: tr('待保存', 'Unsaved changes'), error: tr('保存未完成', 'Not saved') }[saveStatus];
  return <div ref={top} className="space-y-5 text-[var(--color-text)]">
    {!run.done && <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <button type="button" className={`${examButton} inline-flex size-10 items-center justify-center p-0!`}
          aria-label={exitLabel} title={exitLabel} disabled={actionBusy}
          onClick={() => void leave(() => navigate(exitPath, { replace: true }))}>
          <AppIcon name="arrow-left" className="size-5" />
        </button>
        <button ref={navigatorButton} type="button" className={`${examButton} inline-flex h-10 items-center gap-2`} aria-expanded={navigatorOpen} aria-controls={navigatorOpen ? 'exam-question-navigator' : undefined}
          onClick={() => { if (navigatorOpen) closeNavigator(); else setNavigatorOpen(true); }}>
          <AppIcon name="panel" className="h-4 w-4" />{tr('题号', 'Questions')}
        </button>
      </div>
      <span className="text-xs text-[var(--color-text-muted)]" role="status">{statusText}</span>
    </div>}
    {error && <div role="alert" className="rounded-lg bg-[var(--color-warning-bg)] p-3 text-sm"><p>{error}</p><p className="mt-1 text-xs">{tr('当前输入仍保留在本页，请保存成功后再刷新或离开。', 'Your input is still on this page. Save it before refreshing or leaving.')}</p><button disabled={actionBusy} className={`${examButton} mt-2`} onClick={() => void reload()}>{tr('重新载入服务器进度', 'Reload saved progress')}</button></div>}
    <header className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold break-words">{run.title}</h1>
          {run.continuous ? <select className={`${examInput} w-auto!`} aria-label={tr('刷题方式', 'Practice mode')}
            value={run.mode} disabled={actionBusy} onChange={event => void action({ action: 'change_mode', mode: event.target.value as ExamPracticeMode })}>
            {practiceModes.map(mode => <option key={mode} value={mode} disabled={mode === 'wrong' && !run.wrong_count && run.mode !== 'wrong'}>{examModeLabel(lang, mode)}</option>)}
          </select> : <span className="text-sm text-[var(--color-text-muted)]">{examModeLabel(lang, run.mode)}</span>}
          {run.continuous && !!run.wrong_count && !fromWrong && <button type="button" disabled={actionBusy}
            className="text-sm text-[var(--color-accent)] hover:underline disabled:opacity-50"
            onClick={() => void leave(() => navigate(`/exams/wrong/${run.bank_id}`))}>
            {tr('查看错题', 'View mistakes')}
          </button>}
        </div>
        <p className="shrink-0 text-sm text-[var(--color-text-muted)]">{run.done ? tr('本组已完成', 'Set complete') : tr(`已做 ${progress} / ${bankTotal} 题`, `${progress} / ${bankTotal} answered`)}</p>
      </div>
      <progress aria-label={tr('练习进度', 'Practice progress')} className="h-1.5 w-full accent-[var(--color-accent)]" max={bankTotal} value={progress} />
    </header>
    {run.done && <section className={`${examPanel} space-y-4`}>
      <h2 className="text-lg font-semibold">{tr('本轮练习结束', 'Practice round complete')}</h2>
      <p className="text-sm text-[var(--color-text-muted)]">
        {tr(`已答 ${run.answered ?? run.total} 题 · 跳过 ${run.skipped ?? 0} 题`, `${run.answered ?? run.total} answered · ${run.skipped ?? 0} skipped`)}
      </p>
      <div className="flex flex-wrap gap-2">
        {!!run.skipped && <button className={examPrimary} disabled={actionBusy} onClick={() => void action({ action: 'retry_skipped' })}>{tr('继续练跳过题', 'Practice skipped questions')}</button>}
        <button className={run.skipped ? examButton : examPrimary} onClick={() => navigate(exitPath, { replace: true })}>{fromWrong ? tr('返回错题集', 'Back to mistakes') : origin === '/exams/history' ? tr('返回我的练习', 'Back to my practice') : tr('返回题库', 'Back to banks')}</button>
      </div>
    </section>}
    {question && <div className={navigatorOpen ? 'grid items-start gap-5 xl:grid-cols-[14rem_minmax(0,1fr)]' : ''}>
      {navigatorOpen && <ExamQuestionNavigator run={run} lang={lang} busy={actionBusy} onClose={closeNavigator} onSelect={jump} />}
      <div className={helpOpen ? 'grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,0.8fr)]' : 'mx-auto w-full min-w-0 max-w-3xl'}>
      <section ref={answerArea} className={`${examPanel} min-w-0 !p-0`} aria-label={tr('当前题目', 'Current question')}>
        <div className="space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2 text-xs"><span className="font-semibold">{tr(`第 ${number} 题`, `Question ${number}`)}</span><span className="rounded-full bg-[var(--color-accent-light)] px-2.5 py-1 font-medium text-[var(--color-accent)]">{(lang === 'zh' ? examKinds : examKindsEn)[question.kind]}</span>{state.assistance && state.assistance !== 'none' && <span className="text-[var(--color-text-muted)]">{state.assistance === 'revealed' ? tr('已看答案', 'Answer viewed') : tr('已学过背景', 'Background studied')}</span>}</div>
          <h2 className="whitespace-pre-wrap break-words text-lg font-medium leading-relaxed">{question.content}</h2>
          {question.kind === 3 ? (!state.submitted && <label className="block text-sm font-medium" htmlFor="exam-written-answer">{tr('我的回答', 'My answer')}<textarea id="exam-written-answer" rows={7} maxLength={30000} className={`${examInput} mt-2 font-normal`} value={draft.text} disabled={actionBusy} onChange={event => edit({ ...draft, text: event.target.value })} placeholder={tr('先写下你的理解，提交后对照参考答案。', 'Write your understanding, then compare it with the reference answer.')} /></label>)
            : <fieldset disabled={state.submitted || actionBusy} className="space-y-3"><legend className="mb-3 text-xs text-[var(--color-text-muted)]">{question.kind === 2 ? tr('可选择多个选项，全部选对才正确。', 'Choose all correct options. Exact match required.') : tr('选择一个答案', 'Choose one answer')}</legend>{question.options.map(option => {
              const chosen = selected.includes(option.id);
              const correct = !!feedback && answers.includes(option.id);
              const incorrect = !!state.submitted && chosen && !correct;
              const label = correct ? (chosen ? tr('你的选择 · 正确', 'Your choice · correct') : state.submitted ? tr('漏选', 'Missed') : tr('正确选项', 'Correct option')) : incorrect ? tr('你的选择 · 错误', 'Your choice · incorrect') : chosen ? tr('已选择', 'Selected') : '';
              const style = correct ? 'border-[var(--color-success-border)] bg-[var(--color-success-bg)]' : incorrect ? 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)]' : chosen ? 'border-[var(--color-accent)] bg-[var(--color-accent-light)]' : 'border-[var(--color-border)] hover:bg-[var(--color-bg-subtle)]';
              return <label key={option.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm ${style}`}><input className="mt-1 accent-[var(--color-accent)]" type={question.kind === 2 ? 'checkbox' : 'radio'} name="answer" checked={chosen} onChange={() => edit({ ...draft, selected: question.kind === 2 ? (chosen ? draft.selected.filter(id => id !== option.id) : [...draft.selected, option.id]) : [option.id] })} /><span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{option.id}. {option.text}{label && <span className={`mt-1 block text-xs font-medium ${incorrect ? 'text-[var(--color-danger)]' : correct ? 'text-[var(--color-success)]' : 'text-[var(--color-accent)]'}`}>{label}</span>}</span></label>;
            })}</fieldset>}
          {!state.submitted && <label className="flex items-center gap-2 text-sm text-[var(--color-text-muted)]"><input type="checkbox" disabled={actionBusy} checked={draft.uncertain} onChange={event => edit({ ...draft, uncertain: event.target.checked })} />{tr('这题我没把握', 'Not sure about this one')}</label>}
          {feedback && <div ref={feedbackArea} aria-label={tr('答案与解析', 'Answer and explanation')} className="space-y-4 border-t border-[var(--color-border)] pt-5">
            <h3 className={`font-semibold ${!state.submitted || question.kind === 3 ? '' : state.correct ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}`}>{!state.submitted ? tr('参考答案', 'Reference answer') : question.kind === 3 ? tr('看看自己的回答漏了什么', 'Check what your answer missed') : result}</h3>
            {question.kind !== 3 ? <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--color-bg-subtle)] p-3 text-sm"><p><span className="mb-1 block text-xs text-[var(--color-text-muted)]">{tr('你的答案', 'Your answer')}</span>{selected.join('、') || tr('尚未作答', 'Not answered')}</p><p><span className="mb-1 block text-xs text-[var(--color-text-muted)]">{tr('正确答案', 'Correct answer')}</span>{answers.join('、')}</p></div>
              : <div className="grid gap-4 md:grid-cols-2"><div className="min-w-0 rounded-xl border border-[var(--color-border)] p-4"><p className="mb-2 text-sm font-medium">{tr('我的回答', 'My answer')}</p><p className="whitespace-pre-wrap break-words text-sm leading-7">{state.submitted ? state.text : draft.text || tr('尚未作答', 'Not answered')}</p></div><div className="min-w-0 rounded-xl bg-[var(--color-bg-subtle)] p-4"><p className="mb-2 text-sm font-medium">{tr('参考答案', 'Reference answer')}</p><ExamMarkdown>{String(feedback.answer)}</ExamMarkdown></div></div>}
            <div><h4 className="mb-2 text-sm font-medium">{tr('题库解析', 'Bank explanation')}</h4><ExamMarkdown>{feedback.explanation || tr('题库暂未提供解析，可以问 Feynman。', 'No explanation is provided. You can ask Feynman.')}</ExamMarkdown></div>
            {state.submitted && question.kind === 3 && <fieldset className="space-y-3" disabled={actionBusy}><legend className="mb-2 text-sm font-medium">{tr('对照后，你觉得覆盖了多少？', 'How much did your answer cover?')}</legend><p className="text-xs text-[var(--color-text-muted)]">{tr('按意思判断，不必逐字一致。选择一项后就能继续。', 'Compare meaning, not exact wording. Choose one to continue.')}</p><div className="flex flex-wrap gap-2">{(['mastered', 'partial', 'again'] as const).map((assessment, index) => <button key={assessment} type="button" aria-pressed={state.assessment === assessment} className={`${examButton} ${state.assessment === assessment ? 'border-[var(--color-accent)] bg-[var(--color-accent-light)]' : ''}`} onClick={() => void action({ action: 'assess', assessment })}>{[tr('基本答全了', 'Mostly complete'), tr('漏了一些', 'Some points missing'), tr('还没掌握', 'Need to learn')][index]}</button>)}</div></fieldset>}
          </div>}
          <details className="text-xs text-[var(--color-text-muted)]"><summary className="cursor-pointer">{tr('题目来源与练习记录', 'Source and practice details')}</summary><p className="mt-2">{question.source} · {tr('原表行', 'Source row')} {question.source_row}</p><p className="mt-1">{tr('错题、没把握的题和借助讲解完成的题会进入复习。打开助手但未获得讲解不影响记录。', 'Incorrect, uncertain, and assisted answers enter review. Opening the assistant without receiving help does not affect the record.')}</p></details>
        </div>
        <footer className="sticky bottom-0 z-10 rounded-b-xl border-t border-[var(--color-border)] bg-[var(--color-bg-card)] p-4 sm:px-6">
          {state.submitted && question.kind === 3 && !state.assessment && <p className="mb-3 text-xs text-[var(--color-text-muted)]">{tr('先选择上方的一项自评，再继续下一题。', 'Choose a self-assessment above before continuing.')}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={examButton} disabled={run.position === 0 || actionBusy} onClick={() => jump(run.position - 1)}>{tr('上一题', 'Previous question')}</button>
              {run.continuous && state.submitted && <button type="button" className={examButton} disabled={actionBusy} onClick={() => void action({ action: 'redo' })}>{tr('重做此题', 'Redo this question')}</button>}
              {!state.submitted && <button className={examButton} disabled={actionBusy} onClick={() => void action({ action: 'skip' })}>{tr('暂时跳过', 'Skip for now')}</button>}
              <button className={examButton} aria-expanded={helpOpen} onClick={helpOpen ? backToAnswer : openHelp}>{helpOpen ? tr('收起 Feynman', 'Close Feynman') : tr('问 Feynman', 'Ask Feynman')}</button>
            </div>
            <button className={examPrimary} disabled={primaryDisabled} onClick={() => void action({ action: state.submitted ? 'next' : 'submit' })}>{actionBusy ? tr('正在处理…', 'Working…') : state.submitted ? (question.kind === 3 ? tr(`完成自评，${nextLabel}`, `Finish assessment, ${nextLabel.toLowerCase()}`) : nextLabel) : tr('提交答案', 'Submit answer')}</button>
          </div>
        </footer>
      </section>
      {helpOpen && <ExamLearningPanel key={question.id} run={run} lang={lang} busy={teacherBusy} error={teacherError} onAsk={askTeacher} onClose={backToAnswer} onReveal={showAnswer} actionBusy={actionBusy} />}
      </div>
    </div>}
  </div>;
}
