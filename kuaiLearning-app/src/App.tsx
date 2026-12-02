import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Layout } from './components/Layout';
import { MissionPage } from './pages/MissionPage';
import { LessonsPage } from './pages/LessonsPage';
import { LessonDetailPage } from './pages/LessonDetailPage';
import { QuizBankPage } from './pages/QuizBankPage';
import { ExamsPage, ExamManagePage } from './pages/ExamsPage';
import { ExamQuestionListPage } from './pages/ExamQuestionListPage';
import { ExamPracticeEntry, ExamPracticePage } from './pages/ExamPracticePage';
import { ReferencesPage } from './pages/ReferencesPage';
import { LearningRecordsPage } from './pages/LearningRecordsPage';
import { GlossaryPage } from './pages/GlossaryPage';
import { ResourcesPage } from './pages/ResourcesPage';
import { SettingsPage } from './pages/SettingsPage';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import { AuthGate } from './auth/AuthGate';
import { useSettingsStore } from './stores/useSettingsStore';
import { applyTheme, darkModeQuery } from './lib/theme';
import { WorkspaceAccessGate } from './components/WorkspaceAccessGate';
import { useAuth } from './auth/authContext';
import { readSectionPath } from './lib/sectionNavigation';

function AppContent() {
  const { loadWorkspaces } = useWorkspaceStore();
  const theme = useSettingsStore(state => state.settings.theme);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'system') return;
    const media = window.matchMedia(darkModeQuery);
    const syncTheme = () => applyTheme('system');
    media.addEventListener('change', syncTheme);
    return () => media.removeEventListener('change', syncTheme);
  }, [theme]);

  return <Layout />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthGate>
        <Routes>
          <Route element={<AppContent />}>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/learn" element={<StudyHome />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/exams" element={<ExamsPage />} />
            <Route path="/exams/history" element={<ExamsPage history />} />
            <Route path="/exams/banks/:bankId/questions" element={<ExamQuestionListPage />} />
            <Route path="/exams/banks/:bankId/practice" element={<ExamPracticeEntry />} />
            <Route path="/exams/wrong" element={<Navigate to="/exams" replace />} />
            <Route path="/exams/wrong/:bankId" element={<ExamQuestionListPage wrong />} />
            <Route path="/exams/manage" element={<ExamManagePage />} />
            <Route path="/exams/practice/:runId" element={<ExamPracticePage />} />
            <Route path="/workspace/:workspaceId" element={<WorkspaceAccessGate />}>
              <Route path="mission" element={<MissionPage />} />
              <Route path="lessons" element={<LessonsPage />} />
              <Route path="lesson/:lessonId" element={<LessonDetailPage />} />
              <Route path="quiz" element={<QuizBankPage />} />
              <Route path="references" element={<ReferencesPage />} />
              <Route path="records" element={<LearningRecordsPage />} />
              <Route path="glossary" element={<GlossaryPage />} />
              <Route path="resources" element={<ResourcesPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AuthGate>
    </BrowserRouter>
  );
}

function RootRedirect() {
  const { user } = useAuth();
  return <Navigate to={readSectionPath(user.subject, 'last') || '/learn'} replace />;
}

function StudyHome() {
  const { workspaces, activeId, initialized } = useWorkspaceStore();
  if (!initialized) {
    return <div className="py-16 text-center text-sm text-[var(--color-text-muted)]">正在加载当前账号的工作区…</div>;
  }
  const target = activeId || workspaces[0]?.id;
  if (target) {
    return <Navigate to={`/workspace/${target}/mission`} replace />;
  }
  return <MissionPage />;
}
