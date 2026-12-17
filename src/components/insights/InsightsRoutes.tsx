import { Navigate, Route, Routes } from 'react-router-dom';
import { CategoryPage } from './CategoryPage';
import { InsightsHome } from './InsightsHome';
import { InsightsLayout } from './InsightsLayout';

// Keep overview and detail together so opening a product never needs another app download.
export default function InsightsRoutes() {
  return (
    <Routes>
      <Route element={<InsightsLayout />}>
        <Route index element={<InsightsHome />} />
        <Route path="c/*" element={<CategoryPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
