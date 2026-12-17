import { Component, lazy, Suspense, type ReactNode } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Landing } from './components/Landing';

// Only load the kiosk, staff tools or analytics when a visitor opens that view.
const SurveyA = lazy(() => import('./surveys/SurveyA').then(m => ({ default: m.SurveyA })));
const SurveyB = lazy(() => import('./surveys/SurveyB').then(m => ({ default: m.SurveyB })));
const SurveyC = lazy(() => import('./surveys/SurveyC').then(m => ({ default: m.SurveyC })));
const AttendantScreen = lazy(() =>
  import('./components/attendant/AttendantScreen').then(m => ({ default: m.AttendantScreen })),
);
const InsightsLayout = lazy(() =>
  import('./components/insights/InsightsLayout').then(m => ({ default: m.InsightsLayout })),
);
const InsightsHome = lazy(() =>
  import('./components/insights/InsightsHome').then(m => ({ default: m.InsightsHome })),
);
const CategoryPage = lazy(() =>
  import('./components/insights/CategoryPage').then(m => ({ default: m.CategoryPage })),
);

// A kiosk left open during a Pages deployment can reference an old chunk URL.
class RouteBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="landing-main" role="alert">
        <p>Could not open this screen. Check your connection and reload.</p>
        <button className="choice-btn" onClick={() => window.location.reload()}>Reload</button>
      </main>
    );
  }
}

export function App() {
  return (
    <HashRouter>
      <RouteBoundary>
        <Suspense fallback={<main className="landing-main" role="status">Loading…</main>}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/survey-a" element={<SurveyA />} />
            <Route path="/survey-b" element={<SurveyB />} />
            <Route path="/survey-c" element={<SurveyC />} />
            <Route path="/attendant" element={<AttendantScreen />} />
            <Route path="/insights" element={<InsightsLayout />}>
              <Route index element={<InsightsHome />} />
              <Route path="c/*" element={<CategoryPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </RouteBoundary>
    </HashRouter>
  );
}
