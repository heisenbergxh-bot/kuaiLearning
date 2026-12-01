import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from '../i18n/useTranslation';
import { deleteExamDraft, examSections, importExam, listExams, previewExam, publishExam, startExam } from '../api/exams';
import type { ExamBank, ExamPreview } from '../api/exams';
import { examPanel, examButton, examPrimary, examInput, examKinds, examKindsEn, examError } from '../lib/examUi';

function useExamList() {
  const [data, setData] = useState<{ can_manage: boolean; items: ExamBank[] } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setData(await listExams()); setError(''); } catch (reason) { setError(examError(reason)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { data, error, load };
}

export function ExamsPage({ history = false, wrong = false }: { history?: boolean; wrong?: boolean }) {
  const { lang } = useTranslation();
  const tr = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const { data, error, load } = useExamList();
  const [selected, setSelected] = useState<ExamBank | null>(null);
  const [sections, setSections] = useState<string[]>([]);
  const [sheet, setSheet] = useState('');
  const [kind, setKind] = useState('');
  const [limit, setLimit] = useState(20);
  const [busy, setBusy] = useState(false);
  const [startError, setStartError] = useState('');
  const [mode, setMode] = useState<'all' | 'review'>('all');
  const settingsPanel = useRef<HTMLElement>(null);
  const closeSettings = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const practiceOrigin = history ? '/exams/history' : '/exams';
  useEffect(() => {
    if (!selected) return;
    let active = true;
    setSections([]); setSheet(''); setKind(''); setStartError('');
    void examSections(selected.id).then(value => { if (active) setSections(value); })
      .catch(reason => { if (active) setStartError(examError(reason)); });
    const previous = document.activeElement as HTMLElement | null;
    closeSettings.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null);
      if (event.key !== 'Tab') return;
      const nodes = settingsPanel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select');
      if (!nodes?.length) return;
      if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes[nodes.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === nodes[nodes.length - 1]) { event.preventDefault(); nodes[0].focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => { active = false; document.removeEventListener('keydown', keydown); previous?.focus(); };
  }, [selected]);
  const choose = (bank: ExamBank, choice: 'all' | 'review') => { setMode(choice); setSelected(bank); };
  const start = async (mode: 'all' | 'review') => {
    if (!selected || busy) return;
    setBusy(true); setStartError('');
    try {
      const run = await startExam(selected.id, mode, kind === '' ? null : Number(kind), sheet || null, limit);
      navigate(`/exams/practice/${run.id}`, { state: { practiceOrigin } });
    } catch (reason) { setStartError(examError(reason)); } finally { setBusy(false); }
  };
  const banks = data?.items.filter(bank => {
    if (!bank.can_practice) return false;
    if (wrong) return bank.wrong > 0;
    return !history || bank.answered > 0 || Boolean(bank.resume_id);
  });
  return <div className="space-y-5 text-[var(--color-text)]">
    <h1 className="text-2xl font-bold">{wrong ? tr('错题集', 'Mistakes') : history ? tr('我的练习', 'My practice') : tr('考试题库', 'Exam banks')}</h1>
    {wrong && <p className="text-sm text-[var(--color-text-muted)]">{tr('按最近一次作答归集答错的客观题和自评未掌握的问答题。回练答对或自评掌握后，题目会移出错题集。', 'See questions missed on your latest attempt and written answers you marked as needing work. They leave this list once answered correctly or marked as mastered.')}</p>}
    {error && <div role="alert">{error} <button className={examButton} onClick={() => void load()}>{tr('重试', 'Retry')}</button></div>}
    {!data && !error && <p role="status">{tr('正在加载题库…', 'Loading banks…')}</p>}
    {banks?.length === 0 && <div className={examPanel}>{wrong
      ? <>{tr('目前没有错题。', 'You have no mistakes to review.')} <Link to="/exams" className="text-[var(--color-accent)] underline">{tr('去考试题库', 'Browse exam banks')}</Link></>
      : history
      ? <>{tr('还没有练习记录。', 'You have no practice history yet.')} <Link to="/exams" className="text-[var(--color-accent)] underline">{tr('去考试题库', 'Browse exam banks')}</Link></>
      : tr('暂时没有向你发布的考试题库，请联系题库管理员。', 'No exam banks have been published to you. Contact your administrator.')}</div>}
    <div className="grid gap-4 sm:grid-cols-2">{banks?.map(bank => <article key={bank.id} className={`${examPanel} space-y-4`}>
      <h2 className="text-lg font-semibold break-words">{bank.title}</h2>
      {wrong ? <>
        <p className="text-sm text-[var(--color-text-muted)]">{tr(`${bank.wrong} 道错题`, `${bank.wrong} mistakes`)}</p>
        <Link className={examPrimary} to={`/exams/wrong/${bank.id}`}>{tr('查看错题', 'View mistakes')}</Link>
      </> : <>
      <p className="text-sm text-[var(--color-text-muted)]">{tr(`共 ${bank.count} 题 · 已作答 ${bank.answered} · 待复习 ${bank.review}`, `${bank.count} questions · ${bank.answered} attempted · ${bank.review} to review`)}</p>
      <p className="text-xs text-[var(--color-text-muted)]">{tr(`独立答对 ${bank.independent} 题（问答题自评单独记录）`, `${bank.independent} independently correct (written answers are self-assessed)`)}</p>
      <div className="flex flex-wrap gap-2">{bank.resume_id && <Link className={examPrimary} to={`/exams/practice/${bank.resume_id}`} state={{ practiceOrigin }}>{tr('继续上次', 'Resume')}</Link>}
        <button className={bank.resume_id ? examButton : examPrimary} onClick={() => choose(bank, 'all')}>{tr('开始新一组', 'New practice set')}</button>
        <button className={examButton} disabled={bank.review === 0} onClick={() => choose(bank, 'review')}>{tr(`复习薄弱题（${bank.review}）`, `Review weak questions (${bank.review})`)}</button>
        <Link className={examButton} to={`/exams/banks/${bank.id}/questions`}>{tr('查看题目', 'View questions')}</Link></div>
      </>}
    </article>)}</div>
    {selected && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay)] p-4" onClick={event => { if (event.target === event.currentTarget && !busy) setSelected(null); }}><section ref={settingsPanel} role="dialog" aria-modal="true" aria-labelledby="exam-settings-title" className={`${examPanel} max-h-[85dvh] w-full max-w-xl space-y-4 overflow-y-auto shadow-xl`}>
      <div className="flex justify-between gap-3"><div><h2 id="exam-settings-title" className="font-semibold">{mode === 'all' ? tr('开始新一组', 'New practice set') : tr('复习薄弱题', 'Review weak questions')}</h2><p className="mt-1 text-sm text-[var(--color-text-muted)]">{selected.title}</p></div><button ref={closeSettings} disabled={busy} onClick={() => setSelected(null)}>{tr('关闭', 'Close')}</button></div>
      <div className="grid gap-3 sm:grid-cols-3"><label className="text-sm">{tr('工作表 / 分卷', 'Sheet / section')}<select className={examInput} value={sheet} onChange={event => setSheet(event.target.value)}><option value="">{tr('全部', 'All')}</option>{sections.map(value => <option key={value}>{value}</option>)}</select></label>
        <label className="text-sm">{tr('题型', 'Question type')}<select className={examInput} value={kind} onChange={event => setKind(event.target.value)}><option value="">{tr('全部', 'All')}</option>{(lang === 'zh' ? examKinds : examKindsEn).map((value, index) => <option key={index} value={index}>{value}</option>)}</select></label>
        <label className="text-sm">{tr('每组题数', 'Set size')}<select className={examInput} value={limit} onChange={event => setLimit(Number(event.target.value))}>{[10, 20, 50, 100].map(value => <option key={value}>{value}</option>)}</select></label></div>
      {startError && <p role="alert">{startError}</p>}
      <p className="text-xs text-[var(--color-text-muted)]">{mode === 'all' ? tr('从符合条件的题目中随机抽取，不足一组时练习全部可用题目。', 'Questions are sampled without repetition. Smaller banks use all matching questions.') : tr('只练习错题、没把握的题和借助讲解完成的题。', 'Review incorrect, uncertain, and assisted answers.')}</p>
      <div className="flex justify-end"><button className={examPrimary} disabled={busy} onClick={() => void start(mode)}>{busy ? tr('正在准备…', 'Preparing…') : mode === 'all' ? tr('开始练习', 'Start practice') : tr('开始复习', 'Start review')}</button></div>
    </section></div>}
  </div>;
}

export function ExamManagePage() {
  const { lang } = useTranslation();
  const tr = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const { data, error, load } = useExamList();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState('');
  const [preview, setPreview] = useState<ExamPreview | null>(null);
  const [offset, setOffset] = useState(0);
  const [audience, setAudience] = useState('');
  const [scope, setScope] = useState('all');
  useEffect(() => {
    if (!selected) { setPreview(null); return; }
    let active = true;
    setPreview(null);
    void previewExam(selected, offset).then(value => { if (active) setPreview(value); })
      .catch(reason => { if (active) setMessage(examError(reason)); });
    return () => { active = false; };
  }, [selected, offset]);
  const perform = async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setMessage('');
    try { await operation(); } catch (reason) { setMessage(examError(reason)); } finally { setBusy(false); }
  };
  if (!data) return <div role="status">{error || tr('正在加载…', 'Loading…')} {error && <button onClick={() => void load()}>{tr('重试', 'Retry')}</button>}</div>;
  if (!data.can_manage) return <p role="alert">{tr('需要考试题库管理员权限。', 'Exam administrator access is required.')}</p>;
  return <div className="space-y-5 text-[var(--color-text)]"><Link to="/exams" className="text-sm text-[var(--color-accent)]">← {tr('返回考试练习', 'Back to exams')}</Link>
    <h1 className="text-2xl font-bold">{tr('管理考试题库', 'Manage exam banks')}</h1>
    <form className={`${examPanel} space-y-4`} onSubmit={event => { event.preventDefault(); void perform(async () => {
      if (!file) return;
      const result = await importExam(file, title); setSelected(result.id); setOffset(0); await load();
    }); }}>
      <h2 className="font-semibold">{tr('从 Excel 导入草稿', 'Import an Excel draft')}</h2>
      <p className="text-sm text-[var(--color-text-muted)]">{tr('支持 .xlsx / .xls，10MB 内，最多 10000 行。按列：题型、题目内容、选项、答案、解析；后三列维护人信息不导入。首行表头可有可无。', 'Supports .xlsx / .xls, up to 10 MB and 10,000 rows. Columns: type, question, options, answer, explanation. Maintainer columns are ignored. A header is optional.')}</p>
      <p className="text-xs text-[var(--color-text-muted)]">{tr('0 判断 · 1 单选 · 2 多选 · 3 问答。选项 A.内容|B.内容；多选答案 A|B。问答题选项留空。可见工作表作为分卷。', '0 True/false · 1 Single · 2 Multiple · 3 Written. Options: A.Text|B.Text; multiple answers: A|B. Leave options blank for written answers. Visible sheets become sections.')}</p>
      <label className="block text-sm">{tr('题库名称', 'Bank title')}<input required maxLength={200} className={examInput} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label className="block text-sm">{tr('Excel 文件', 'Excel file')}<input required type="file" accept=".xlsx,.xls" className="mt-2 block max-w-full text-sm" onChange={event => { const value = event.target.files?.[0] || null; setFile(value); if (value && !title) setTitle(value.name.replace(/\.[^.]+$/, '')); }} /></label>
      <button className={examPrimary} disabled={busy || !file}>{tr('上传并预览', 'Upload and preview')}</button>
    </form>
    {message && <p role="alert" className="text-[var(--color-warning)]">{message}</p>}
    <div className="flex flex-wrap gap-2">{data.items.map(bank => <button disabled={busy} className={`${examButton} ${selected === bank.id ? 'border-[var(--color-accent)]' : ''}`} key={bank.id} onClick={() => { setSelected(bank.id); setOffset(0); }}>{bank.title} · {bank.status === 'draft' ? tr('草稿', 'Draft') : tr('已发布', 'Published')}</button>)}</div>
    {preview && <section className={`${examPanel} space-y-4`}>
      <h2 className="font-semibold">{preview.title} · {preview.count} {tr('道有效题目', 'valid questions')}</h2>
      <p className="break-all text-xs text-[var(--color-text-muted)]">{preview.filename}</p>
      {preview.errors.length > 0 && <div role="alert" className="max-h-64 overflow-auto rounded-lg bg-[var(--color-warning-bg)] p-3 text-sm"><p className="mb-2 font-medium">{tr(`发现 ${preview.errors.length} 个错误，修正文件并重新导入后才能发布。`, `${preview.errors.length} errors. Correct the file and reimport before publishing.`)}</p>{preview.errors.map((item, index) => <p key={index}>{item.sheet} · {tr('行', 'row')} {item.row}：{item.message}</p>)}</div>}
      {preview.status === 'draft' && <div className="space-y-3 border-b border-[var(--color-border)] pb-4">
        <label className="block text-sm">{tr('发布范围', 'Audience')}<select className={examInput} value={scope} onChange={event => setScope(event.target.value)}><option value="all">{tr('所有已登录同事', 'All signed-in colleagues')}</option><option value="selected">{tr('指定账号', 'Specific accounts')}</option></select></label>
        {scope === 'selected' && <label className="block text-sm">{tr('账号 subject，每行一个（与 /api/v1/me 返回值一致）', 'Account subjects, one per line (from /api/v1/me)')}<textarea className={examInput} value={audience} onChange={event => setAudience(event.target.value)} /></label>}
        <p className="text-xs text-[var(--color-text-muted)]">{tr('发布后题目与答案保持不变。修改请导入为新题库，已有作答记录仍保留原题。', 'Published questions are immutable. Import changes as a new bank; existing attempts retain the original questions.')}</p>
        <div className="flex gap-2"><button className={examPrimary} disabled={busy || preview.errors.length > 0 || !preview.count || (scope === 'selected' && !audience.trim())} onClick={() => void perform(async () => {
          await publishExam(selected, scope === 'all' ? [] : audience.split(/\r?\n/).map(item => item.trim()).filter(Boolean));
          setPreview({ ...preview, status: 'published' }); await load();
        })}>{tr('发布题库', 'Publish bank')}</button>
          <button className={examButton} disabled={busy} onClick={() => { if (confirm(tr('删除此未发布草稿？', 'Delete this unpublished draft?'))) void perform(async () => { await deleteExamDraft(selected); setSelected(''); await load(); }); }}>{tr('删除草稿', 'Delete draft')}</button></div>
      </div>}
      <p className="text-xs text-[var(--color-text-muted)]">{tr('管理员核对视图：包含标准答案，发布前请核对题目与答案是否匹配。', 'Administrator preview: includes answers. Verify the question–answer pairing before publishing.')}</p>
      {preview.items.map(item => <article key={item.id} className="space-y-2 border-b border-[var(--color-border)] pb-4 text-sm"><p className="text-xs text-[var(--color-text-muted)]">{item.source} · {item.source_row} · {(lang === 'zh' ? examKinds : examKindsEn)[item.kind]}</p><p className="whitespace-pre-wrap font-medium">{item.content}</p>{item.options.map(option => <p key={option.id}>{option.id}. {option.text}</p>)}<p className="whitespace-pre-wrap">{tr('答案：', 'Answer: ')}{Array.isArray(item.answer) ? item.answer.join(' | ') : item.answer}</p><p className="whitespace-pre-wrap text-[var(--color-text-muted)]">{item.explanation}</p></article>)}
      <div className="flex items-center gap-3"><button className={examButton} disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>{tr('上一页', 'Previous')}</button><span className="text-xs">{Math.floor(offset / 50) + 1}</span><button className={examButton} disabled={offset + 50 >= preview.count} onClick={() => setOffset(offset + 50)}>{tr('下一页', 'Next')}</button></div>
    </section>}
  </div>;
}
