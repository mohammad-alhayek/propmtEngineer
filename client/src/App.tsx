import { Navigate, Route, Routes } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { ApiProvider } from './context/ApiContext';
import { PreferencesProvider } from './i18n';
import Analyzer from './pages/Analyzer';
import Comparison from './pages/Comparison';
import Library from './pages/Library';
import Playground from './pages/Playground';
import ProjectDetail from './pages/ProjectDetail';
import Projects from './pages/Projects';

export function AppRoutes() {
  return (
    <PreferencesProvider>
    <ApiProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/projects" replace />} />
          <Route path="analyzer" element={<Analyzer />} />
          <Route path="projects" element={<Projects />} />
          <Route path="projects/:projectId" element={<ProjectDetail />} />
          <Route path="playground" element={<Playground />} />
          <Route path="comparison" element={<Comparison />} />
          <Route path="library" element={<Library />} />
          <Route path="*" element={<Navigate to="/projects" replace />} />
        </Route>
      </Routes>
    </ApiProvider>
    </PreferencesProvider>
  );
}
