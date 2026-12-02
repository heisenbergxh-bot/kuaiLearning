import { useCallback, useEffect, useRef, useState } from 'react';
import { actOnExam, askExamTeacher, readExamRun } from '../api/exams';
import type { ExamAction, ExamDraft, ExamRun } from '../api/exams';
import { examError } from './examUi';

const blankDraft = (): ExamDraft => ({ selected: [], text: '', uncertain: false });

export const feynmanOpening = (lang: 'zh' | 'en') => lang === 'zh'
  ? '先讲理解本题需要的背景，再联系题干中的关键条件。最后只问一个扣题的小问题，请我用自己的话解释。提交前请保留原题答案。'
  : 'Explain the background needed for this question, connect it to a key condition in the prompt, then ask one directly relevant question for me to explain in my own words. Keep the answer hidden before submission.';

export function useExamPractice(runId: string, lang: 'zh' | 'en') {
  const [run, setRun] = useState<ExamRun | null>(null);
  const [draft, setDraft] = useState<ExamDraft>(blankDraft);
  const [error, setError] = useState('');
  const [teacherError, setTeacherError] = useState('');
  const [actionBusy, setActionBusy] = useState(0);
  const [teacherBusy, setTeacherBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  const [helpOpen, setHelpOpen] = useState(false);
  const latest = useRef<ExamRun | null>(null);
  const draftRef = useRef(draft);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const alive = useRef(true);
  const teacherTicket = useRef(0);
  const loadTicket = useRef(0);
  const invalidateRequests = useCallback(() => { teacherTicket.current++; loadTicket.current++; }, []);

  const accept = useCallback((incoming: ExamRun) => {
    const previous = latest.current;
    let value = incoming;
    if (previous && previous.question?.id === incoming.question?.id && previous.mode === incoming.mode
        && !(incoming.state.retaking && !previous.state.retaking)) {
      // Teacher replies and answer responses may arrive out of order. Preserve
      // the newest answer state and the newest auxiliary learning content.
      const base = previous.revision > incoming.revision ? previous : incoming;
      const help = (previous.state.teacher_revision || 0) > (incoming.state.teacher_revision || 0) ? previous : incoming;
      value = { ...base, state: { ...base.state, teacher: help.state.teacher,
        learning_card: help.state.learning_card, teacher_revision: help.state.teacher_revision } };
      if (!base.state.submitted && help.state.assistance === 'learned' && base.state.assistance !== 'revealed') value.state.assistance = 'learned';
    }
    if (!value.question_numbers && previous?.total === value.total) {
      value = { ...value, question_numbers: previous.question_numbers };
    }
    const changed = !previous || previous.question?.id !== value.question?.id || previous.mode !== value.mode
      || (!previous.state.retaking && value.state.retaking);
    latest.current = value;
    if (!alive.current) return;
    setRun(value);
    if (changed) {
      const next = { selected: value.state.selected || [], text: value.state.text || '', uncertain: value.state.uncertain || false };
      draftRef.current = next; setDraft(next);
      teacherTicket.current++; setTeacherBusy(false); setTeacherError('');
      setHelpOpen(false); setSaveStatus('saved');
    }
  }, []);

  const reload = useCallback(async () => {
    const ticket = ++loadTicket.current;
    try {
      const result = await readExamRun(runId);
      if (!alive.current || loadTicket.current !== ticket) return;
      latest.current = null; accept(result); setError('');
    } catch (reason) { if (alive.current && loadTicket.current === ticket) setError(examError(reason)); }
  }, [accept, runId]);
  useEffect(() => {
    alive.current = true; void reload();
    return () => { alive.current = false; invalidateRequests(); };
  }, [reload, invalidateRequests]);

  const enqueue = useCallback((operation: () => Promise<void>, foreground = true): Promise<boolean> => {
    if (foreground) setActionBusy(value => value + 1);
    const next = queue.current.catch(() => {}).then(async () => {
      if (!alive.current) return false;
      try { await operation(); if (alive.current) setError(''); return true; }
      catch (reason) { if (alive.current) { setError(examError(reason)); setSaveStatus('error'); } return false; }
      finally { if (alive.current && foreground) setActionBusy(value => value - 1); }
    });
    queue.current = next;
    return next;
  }, []);

  const save = useCallback(async () => {
    const current = latest.current;
    if (!current || current.done || current.state.submitted) return;
    const value = draftRef.current;
    const saved = { selected: current.state.selected || [], text: current.state.text || '', uncertain: current.state.uncertain || false };
    if (JSON.stringify(value) === JSON.stringify(saved)) return;
    setSaveStatus('saving');
    accept(await actOnExam(runId, current.revision, { action: 'save', ...value }));
    if (alive.current) setSaveStatus(JSON.stringify(draftRef.current) === JSON.stringify(value) ? 'saved' : 'dirty');
  }, [accept, runId]);

  const edit = (value: ExamDraft) => { draftRef.current = value; setDraft(value); setSaveStatus('dirty'); };
  const questionId = run?.question?.id;
  const submitted = run?.state.submitted;
  useEffect(() => {
    if (!questionId || submitted) return;
    const timer = window.setTimeout(() => {
      void enqueue(async () => { if (latest.current?.question?.id === questionId) await save(); }, false);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [draft, questionId, submitted, enqueue, save]);

  const action = (payload: ExamAction) => {
    const id = latest.current?.question?.id;
    return enqueue(async () => {
      if (latest.current?.question?.id !== id) return;
      if (['learn', 'reveal', 'jump', 'change_mode'].includes(payload.action)) await save();
      const current = latest.current!;
      const request = payload.action === 'submit' || payload.action === 'skip'
        ? { ...payload, ...draftRef.current } : payload;
      accept(await actOnExam(runId, current.revision, request));
      if (['submit', 'next', 'skip', 'jump', 'retry_skipped'].includes(payload.action)) setSaveStatus('saved');
    });
  };

  const askTeacher = async (question: string, mode: 'background' | 'chat' = 'chat') => {
    if (!question.trim() || teacherBusy) return false;
    const id = latest.current?.question?.id;
    const ticket = ++teacherTicket.current;
    setTeacherBusy(true); setTeacherError('');
    let revision = 0;
    // Only the brief save participates in the answer queue. Model latency does
    // not block editing, submission, leaving, or advancing to the next question.
    const ready = await enqueue(async () => { await save(); revision = latest.current!.revision; }, false);
    if (!ready || !alive.current || latest.current?.question?.id !== id || ticket !== teacherTicket.current) {
      if (alive.current && ticket === teacherTicket.current) setTeacherBusy(false);
      return false;
    }
    try {
      const reply = await askExamTeacher(runId, revision, question, lang, mode);
      if (!alive.current || ticket !== teacherTicket.current || latest.current?.question?.id !== id) return false;
      accept(reply); return true;
    } catch (reason) {
      if (alive.current && ticket === teacherTicket.current && latest.current?.question?.id === id) setTeacherError(examError(reason));
      return false;
    } finally { if (alive.current && ticket === teacherTicket.current) setTeacherBusy(false); }
  };

  const openHelp = () => {
    setHelpOpen(true);
    // Showing the panel alone never changes grading metadata.
    if (!latest.current?.state.learning_card && !latest.current?.state.teacher?.length && !teacherBusy) {
      void askTeacher(feynmanOpening(lang), 'background');
    }
  };
  const leave = (onSaved: () => void) => enqueue(async () => { await save(); onSaved(); });
  return { run, draft, edit, error, reload, action, actionBusy: actionBusy > 0,
    saveStatus, teacherBusy, teacherError, askTeacher, helpOpen, openHelp,
    closeHelp: () => setHelpOpen(false), leave };
}
