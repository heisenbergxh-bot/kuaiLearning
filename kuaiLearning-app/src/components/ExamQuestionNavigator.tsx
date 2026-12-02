import { useEffect, useRef, useState } from 'react';
import type { ExamRun } from '../api/exams';
import { examButton, examInput } from '../lib/examUi';

const pageSize = 100;
const narrowScreen = '(max-width: 1279px)';

interface Props {
  run: ExamRun;
  lang: 'zh' | 'en';
  busy: boolean;
  onClose: () => void;
  onSelect: (position: number) => void;
}

export function ExamQuestionNavigator({ run, lang, busy, onClose, onSelect }: Props) {
  const tr = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const [mobile, setMobile] = useState(() => window.matchMedia?.(narrowScreen).matches ?? false);
  const [page, setPage] = useState(() => Math.floor(run.position / pageSize));
  const [numberQuery, setNumberQuery] = useState('');
  const [numberMissing, setNumberMissing] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const query = window.matchMedia?.(narrowScreen);
    if (!query) return;
    const update = () => setMobile(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => setPage(Math.floor(run.position / pageSize)), [run.position]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    if (mobile) closeButton.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && (mobile || panel.current?.contains(document.activeElement))) {
        event.preventDefault();
        closeRef.current();
      }
      if (event.key !== 'Tab' || !mobile) return;
      const buttons = panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
      if (!buttons?.length) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.removeEventListener('keydown', keydown);
      if (mobile) previous?.focus({ preventScroll: true });
    };
  }, [mobile]);

  const answered = new Set(run.answered_positions);
  const skipped = new Set(run.skipped_positions);
  const wrong = new Set(run.wrong_positions);
  const first = page * pageSize;
  const last = Math.min(first + pageSize, run.total);
  const goToQuestion = (position: number) => {
    if (mobile) onClose();
    if (position !== run.position) onSelect(position);
  };

  return <>
    <button type="button" tabIndex={-1} aria-label={tr('收起题号面板', 'Close question navigator')} onClick={onClose}
      className="fixed inset-0 z-40 bg-[var(--color-overlay)] xl:hidden" />
    <aside ref={panel} id="exam-question-navigator" role={mobile ? 'dialog' : undefined} aria-modal={mobile || undefined}
      aria-labelledby="exam-question-navigator-title"
      className="fixed inset-y-0 left-0 z-50 flex w-[min(20rem,85vw)] flex-col gap-4 overflow-y-auto border border-[var(--color-border)] bg-[var(--color-bg-card)] p-4 shadow-xl xl:sticky xl:inset-auto xl:top-0 xl:z-auto xl:max-h-[calc(100dvh-6rem)] xl:w-full xl:rounded-xl xl:shadow-none">
      <div className="flex items-center justify-between gap-2">
        <h2 id="exam-question-navigator-title" className="font-semibold">{tr('题号', 'Questions')}</h2>
        <button type="button" ref={closeButton} className={examButton} onClick={onClose}>{tr('收起', 'Close')}</button>
      </div>
      <div className="flex flex-wrap gap-2 text-xs text-[var(--color-text-muted)]">
        <span className="rounded border border-[var(--color-success)]/50 bg-[var(--color-success-bg)] px-1.5 py-0.5 text-[var(--color-success)]">{tr('已答', 'Answered')}</span>
        <span className="rounded border border-[var(--color-border)] px-1.5 py-0.5">{tr('未答', 'Unanswered')}</span>
        <span className="rounded border border-dashed border-[var(--color-warning)]/60 bg-[var(--color-warning-bg)] px-1.5 py-0.5 text-[var(--color-warning)]">{tr('已跳过', 'Skipped')}</span>
        {run.continuous && <span className="rounded border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-1.5 py-0.5 text-[var(--color-danger)]">{tr('错题', 'Mistakes')}</span>}
      </div>
      {run.total > pageSize && <form className="flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault();
        if (busy) return;
        const number = Number(numberQuery);
        const position = run.question_numbers?.indexOf(number) ?? number - 1;
        if (!Number.isInteger(position) || position < 0 || position >= run.total) {
          setNumberMissing(true);
          return;
        }
        goToQuestion(position);
      }}>
        <input className={`${examInput} min-w-0 flex-1`} inputMode="numeric" pattern="[0-9]+" required
          placeholder={tr('输入题号', 'Question number')} aria-label={tr('输入题号', 'Question number')}
          value={numberQuery} onChange={event => { setNumberQuery(event.target.value); setNumberMissing(false); }} />
        <button type="submit" className={examButton} disabled={busy}>{tr('跳转', 'Go')}</button>
        {numberMissing && <p role="status" className="basis-full text-xs text-[var(--color-warning)]">{tr('本轮没有这个题号。', 'That question is outside this session.')}</p>}
      </form>}
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-5 xl:grid-cols-4">
        {Array.from({ length: last - first }, (_, index) => {
          const position = first + index;
          const number = run.question_numbers?.[position] ?? position + 1;
          const current = position === run.position;
          const status = wrong.has(position) ? tr('错题', 'Mistake') : answered.has(position) ? tr('已答', 'Answered') : skipped.has(position) ? tr('已跳过', 'Skipped') : tr('未答', 'Unanswered');
          const style = wrong.has(position) ? 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
            : answered.has(position) ? 'border-[var(--color-success)]/50 bg-[var(--color-success-bg)] text-[var(--color-success)]'
            : skipped.has(position) ? 'border-dashed border-[var(--color-warning)]/60 bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
              : 'border-[var(--color-border)]';
          return <button key={position} type="button" disabled={busy}
            aria-current={current ? 'step' : undefined} aria-label={tr(`第 ${number} 题，${status}`, `Question ${number}, ${status}`)}
            className={`min-h-9 rounded-lg border px-1 text-xs font-medium tabular-nums hover:border-[var(--color-accent)] disabled:opacity-60 ${style} ${current ? 'ring-2 ring-[var(--color-accent)] ring-offset-1 ring-offset-[var(--color-bg-card)]' : ''}`}
            onClick={() => goToQuestion(position)}>{number}</button>;
        })}
      </div>
      {run.total > pageSize && <nav className="flex items-center justify-between gap-2 text-xs" aria-label={tr('题号分页', 'Question index pages')}>
        <button type="button" className={examButton} disabled={!page} onClick={() => setPage(value => value - 1)} aria-label={tr('上一页题号', 'Previous index page')}>←</button>
        <span>{page + 1} / {Math.ceil(run.total / pageSize)}</span>
        <button type="button" className={examButton} disabled={last >= run.total} onClick={() => setPage(value => value + 1)} aria-label={tr('下一页题号', 'Next index page')}>→</button>
      </nav>}
    </aside>
  </>;
}
