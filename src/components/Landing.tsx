import { useContext, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Hanger } from './Hanger';
import { VisualStyleContext } from './VisualStyle';
import room from '../studio/room.jpg';

const views = [
  {
    path: '/survey-c',
    label: 'Shopper',
    original: 'Request a different size or give feedback on your items.',
    studio: 'Request a size, give feedback or find similar items.',
  },
  {
    path: '/attendant',
    label: 'Attendant',
    original: 'Check in shoppers, manage rooms and deliver requests.',
    studio: 'Check in shoppers and handle requests.',
  },
  {
    path: '/insights',
    label: 'Product insights',
    original: 'Explore ratings and purchase intent by product.',
    studio: 'Explore ratings and purchase intent.',
  },
];

export function Landing() {
  const style = useContext(VisualStyleContext);
  useEffect(() => {
    document.title = 'Fitting room';
  }, []);

  const archive = (
    <nav className={style === 'studio' ? 'entry-archive' : 'archived-views'} aria-label="Archived survey variants">
      Earlier surveys
      <Link to="/survey-a">Survey A</Link>
      <Link to="/survey-b">Survey B</Link>
    </nav>
  );

  if (style === 'studio') {
    return (
      <main className="studio-entry">
        <div className="entry-content">
          <div className="entry-mark"><Hanger /> KW Flagship</div>
          <div className="entry-directory">
            <h1>Fitting <em>room</em></h1>
            <nav aria-label="Choose a view">
              {views.map(({ path, label, studio }, index) => (
                <Link key={path} to={path}>
                  <span aria-hidden="true" className="entry-number">0{index + 1}</span>
                  <span className="entry-label"><strong>{label}</strong>{studio}</span>
                  <svg width="28" height="26" viewBox="0 0 28 26" fill="none" aria-hidden="true">
                    <path d="M2 13h23M16 4l9 9-9 9" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </Link>
              ))}
            </nav>
          </div>
          {archive}
        </div>
        <div className="entry-image"><img src={room} alt="" fetchPriority="high" /></div>
      </main>
    );
  }

  return (
    <div className="app-shell launcher">
      <main className="landing-main">
        <div className="view-picker">
          <div className="launcher-mark">
            <Hanger /> Fitting room
          </div>
          <h1>Choose a view</h1>
          <nav aria-label="Fitting room views">
            {views.map(({ path, label, original }) => (
              <Link key={path} to={path} className="view-row">
                <span>
                  <strong>{label}</strong>
                  {original}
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
          {archive}
        </div>
      </main>
    </div>
  );
}
