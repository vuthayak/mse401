import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Hanger } from './Hanger';

const views = [
  ['/survey-c', 'Shopper', 'Request a different size or give feedback on your items.'],
  ['/attendant', 'Attendant', 'Check in shoppers, manage rooms and deliver requests.'],
  ['/insights', 'Product insights', 'Explore ratings and purchase intent by product.'],
];

export function Landing() {
  useEffect(() => {
    document.title = 'Fitting room';
  }, []);

  return (
    <div className="app-shell launcher">
      <main className="landing-main">
        <div className="view-picker">
          <div className="launcher-mark">
            <Hanger /> Fitting room
          </div>
          <h1>Choose a view</h1>
          <nav aria-label="Fitting room views">
            {views.map(([path, label, description]) => (
              <Link key={path} to={path} className="view-row">
                <span>
                  <strong>{label}</strong>
                  {description}
                </span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="24"
                  height="24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 12h16m-7-7 7 7-7 7" />
                </svg>
              </Link>
            ))}
          </nav>
          <nav className="archived-views" aria-label="Archived survey variants">
            Earlier surveys
            <Link to="/survey-a">Survey A</Link>
            <Link to="/survey-b">Survey B</Link>
          </nav>
        </div>
      </main>
    </div>
  );
}
