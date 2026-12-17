import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { CategoryPage } from './CategoryPage';
import { ComparisonDashboard } from './ComparisonDashboard';
import { InsightsHome } from './InsightsHome';
import { InsightsLayout } from './InsightsLayout';

// Keep overview and detail together so opening a product never needs another app download.
export default function InsightsRoutes() {
  const [params] = useSearchParams();
  const comparison = params.get('view') === 'compare';
  return (
    <Routes>
      <Route element={<InsightsLayout comparison={comparison} />}>
        <Route index element={comparison ? <ComparisonDashboard /> : <InsightsHome />} />
        <Route path="c/*" element={comparison ? <ComparisonDashboard /> : <CategoryPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
