import { Navigate, Route, Routes } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { ApiProvider } from './context/ApiContext';
import Analyzer from './pages/Analyzer';
import Comparison from './pages/Comparison';
import Home from './pages/Home';
import Library from './pages/Library';
import Playground from './pages/Playground';
import ProjectDetail from './pages/ProjectDetail';
import Projects from './pages/Projects';

export function AppRoutes() {
  return (
    <ApiProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="analyzer" element={<Analyzer />} />
          <Route path="projects" element={<Projects />} />
          <Route path="projects/:projectId" element={<ProjectDetail />} />
          <Route path="playground" element={<Playground />} />
          <Route path="comparison" element={<Comparison />} />
          <Route path="library" element={<Library />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ApiProvider>
  );
}
