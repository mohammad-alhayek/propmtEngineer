import { Navigate, Route, Routes } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { ApiProvider } from './context/ApiContext';
import Analyzer from './pages/Analyzer';
import Comparison from './pages/Comparison';
import Home from './pages/Home';
import Library from './pages/Library';
import Playground from './pages/Playground';
import PromptBuilder from './pages/PromptBuilder';

export function AppRoutes() {
  return (
    <ApiProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="analyzer" element={<Analyzer />} />
          <Route path="builder" element={<PromptBuilder />} />
          <Route path="playground" element={<Playground />} />
          <Route path="comparison" element={<Comparison />} />
          <Route path="library" element={<Library />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ApiProvider>
  );
}
