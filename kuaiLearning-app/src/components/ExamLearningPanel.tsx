import { useEffect, useRef, useState } from 'react';
import type { ExamRun } from '../api/exams';
import { examButton, examInput, examPrimary } from '../lib/examUi';
import { feynmanOpening } from '../lib/useExamPractice';
import { ExamMarkdown } from './ExamMarkdown';

interface Props {
  run: ExamRun;
  lang: 'zh' | 'en';
  busy: boolean;
  error: string;
  onClose: () => void;
  onAsk: (question: string, mode?: 'background' | 'chat') => Promise<boolean>;
  onReveal: () => void;
  actionBusy: boolean;
}

export function ExamLearningPanel({ run, lang, busy, error, onClose, onAsk, onReveal, actionBusy }: Props) {
  const tr = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const [prompt, setPrompt] = useState('');
  const [pendingMessage, setPendingMessage] = useState('');
  const [mobile, setMobile] = useState(() => window.matchMedia?.('(max-width: 1023px)').matches ?? false);
  const panel = useRef<HTMLElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const query = window.matchMedia?.('(max-width: 1023px)');
    if (!query) return;
    const update = () => setMobile(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    if (mobile) closeButton.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); }
      if (event.key !== 'Tab' || !mobile) return;
      const elements = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea, a[href]');
      if (!elements?.length) return;
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.removeEventListener('keydown', keydown);
      if (mobile) previous?.focus({ preventScroll: true });
    };
  }, [mobile]);

  const { learning_card: opening, teacher: history = [] } = run.state;
  const oldOpening = !opening && history[0]?.role === 'user'
    && /背景学习卡|Explain the key concepts/.test(history[0].content);
  const messages = opening ? [{ role: 'assistant', content: opening }, ...history]
    : oldOpening ? history.slice(1) : history;

  useEffect(() => {
    const log = conversation.current;
    if (!log) return;
    const lastTurn = log.lastElementChild;
    log.scrollTop = busy || !lastTurn
      ? log.scrollHeight
      : log.scrollTop + lastTurn.getBoundingClientRect().top - log.getBoundingClientRect().top - 16;
  }, [run.state.learning_card, run.state.teacher, busy, pendingMessage]);

  async function send(value: string) {
    if (!value.trim() || busy) return;
    setPendingMessage(value);
    if (await onAsk(value)) setPrompt(current => current === value ? '' : current);
    setPendingMessage('');
  }

  return <>
    <button type="button" tabIndex={-1} aria-label={tr('收起 Feynman', 'Close Feynman')} className="fixed inset-0 z-40 bg-[var(--color-overlay)] lg:hidden" onClick={onClose} />
    <aside ref={panel} role={mobile ? 'dialog' : 'complementary'} aria-modal={mobile || undefined}
      aria-labelledby="exam-teacher-title"
      className="fixed inset-x-0 bottom-0 z-50 flex max-h-[86dvh] flex-col rounded-t-2xl border border-[var(--color-border)] bg-[var(--color-bg-card)] shadow-xl lg:sticky lg:inset-auto lg:top-0 lg:z-auto lg:max-h-[calc(100dvh-8rem)] lg:rounded-2xl lg:shadow-none">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border)] p-4">
        <div className="flex items-center gap-3">
          <img src="/feynman-avatar.png" alt="" width={36} height={36} className="feynman-avatar size-9 rounded-full" />
          <h2 id="exam-teacher-title" className="font-semibold">Feynman</h2>
        </div>
        <button ref={closeButton} className={examButton} onClick={onClose}>{tr('收起', 'Close')}</button>
      </header>
      <div ref={conversation} role="log" aria-label={tr('当前题目的对话', 'Conversation for this question')} className="min-h-0 space-y-4 overflow-y-auto p-4">
        {messages.map((message, index) => message.role === 'user'
          ? <p key={index} className="ml-auto max-w-[90%] whitespace-pre-wrap break-words rounded-2xl bg-[var(--color-bg-subtle)] px-4 py-2 text-sm">{message.content}</p>
          : <div key={index} className="flex items-start gap-3">
            <img src="/feynman-avatar.png" alt="" width={24} height={24} className="mt-2 size-6 shrink-0 rounded-full" />
            <ExamMarkdown>{message.content}</ExamMarkdown>
          </div>)}
        {busy && pendingMessage && <p className="ml-auto max-w-[90%] whitespace-pre-wrap break-words rounded-2xl bg-[var(--color-bg-subtle)] px-4 py-2 text-sm">{pendingMessage}</p>}
        {busy && <p role="status" className="text-sm text-[var(--color-text-muted)]">{tr('Feynman 正在思考…', 'Feynman is thinking…')}</p>}
        {error && <div role="alert" className="rounded-lg bg-[var(--color-warning-bg)] p-3 text-sm">
          <p>{error}</p>
          <button className={`${examButton} mt-2`} disabled={busy} onClick={() => {
            if (!messages.length) void onAsk(feynmanOpening(lang), 'background');
            else if (prompt.trim()) void send(prompt);
          }} hidden={messages.length > 0 && !prompt.trim()}>{tr('重试', 'Retry')}</button>
        </div>}
      </div>
      <form className="shrink-0 space-y-3 border-t border-[var(--color-border)] p-4" onSubmit={event => {
        event.preventDefault();
        void send(prompt);
      }}>
        <label className="sr-only" htmlFor="feynman-message">{tr('发消息给 Feynman', 'Message Feynman')}</label>
        <textarea id="feynman-message" className={examInput} rows={2} maxLength={2000}
          value={prompt} onChange={event => setPrompt(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void send(prompt);
          }}
          placeholder={tr('发消息给 Feynman', 'Message Feynman')} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-3 text-xs text-[var(--color-text-muted)]">
            <button type="button" className="underline" onClick={onClose}>{tr('回到题目', 'Back to question')}</button>
            {!run.state.feedback && <button type="button" className="underline" disabled={actionBusy} onClick={onReveal}>{tr('看参考答案', 'Show reference answer')}</button>}
          </div>
          <button className={examPrimary} disabled={busy || !prompt.trim()}>{tr('发送', 'Send')}</button>
        </div>
      </form>
    </aside>
  </>;
}
