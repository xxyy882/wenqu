import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { TodayPage } from './pages/Today';
import { LibraryPage } from './pages/Library';
import { SourceDetailPage } from './pages/SourceDetail';
import { StudyPage } from './pages/Study';
import { MemoryPage } from './pages/Memory';
import { GraphPage } from './pages/Graph';
import { TutorPage } from './pages/Tutor';
import { StatsPage } from './pages/Stats';
import { SciencePage } from './pages/Science';
import { SettingsPage } from './pages/Settings';
import { NotFoundPage } from './pages/NotFound';

export function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/study" element={<StudyPage />} />
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/today" replace />} />
          <Route path="/today" element={<TodayPage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/library/:id" element={<SourceDetailPage />} />
          <Route path="/memory" element={<MemoryPage />} />
          <Route path="/graph" element={<GraphPage />} />
          <Route path="/tutor" element={<TutorPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/science" element={<SciencePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
