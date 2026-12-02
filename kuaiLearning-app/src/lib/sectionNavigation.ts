export function isExamPath(path: string) {
  return path === '/exams' || path.startsWith('/exams/');
}

export function isStudyPath(path: string) {
  return path === '/learn' || /^\/workspace\/[^/]+\/(mission|lessons|lesson\/[^/]+|quiz|references|records|glossary|resources)$/.test(path);
}

export function isWrongQuestionsPath(path: string) {
  return /^\/exams\/wrong\/[^/?#]+(?:\?[^#]*)?$/.test(path);
}

export function readSectionPath(subject: string, section: 'study' | 'exam' | 'last') {
  try {
    const path = localStorage.getItem(`kuai-section:${subject}:${section}`);
    if (!path) return null;
    if (section !== 'exam' && isStudyPath(path)) return path;
    if (section !== 'study' && (
      ['/exams', '/exams/history', '/exams/manage'].includes(path)
      || isWrongQuestionsPath(path) || /^\/exams\/banks\/[^/]+\/questions$/.test(path)
    )) return path;
  } catch { /* storage is optional */ }
  return null;
}

export function rememberSectionPath(subject: string, path: string) {
  if (/^\/exams\/banks\/[^/]+\/practice$/.test(path)) return;
  const section = isStudyPath(path) ? 'study' : isExamPath(path) && !path.startsWith('/exams/practice/') ? 'exam' : null;
  if (!section) return;
  try {
    localStorage.setItem(`kuai-section:${subject}:${section}`, path);
    localStorage.setItem(`kuai-section:${subject}:last`, path);
  } catch { /* storage is optional */ }
}
