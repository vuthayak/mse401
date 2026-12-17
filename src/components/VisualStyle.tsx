import { createContext, useLayoutEffect, useState, type ReactNode } from 'react';
import '../studio/style.css';

type Style = 'original' | 'studio';
const storageKey = 'mse401.visualStyle';
export const VisualStyleContext = createContext<Style>('original');

function savedStyle(): Style {
  try {
    if (window.localStorage.getItem(storageKey) === 'studio') return 'studio';
  } catch {
    // Some kiosk browsers disable access to storage.
  }
  return 'original';
}

export function VisualStyle({ children }: { children: ReactNode }) {
  const [style, setStyle] = useState(savedStyle);

  useLayoutEffect(() => {
    document.documentElement.dataset.look = style;
    return () => { delete document.documentElement.dataset.look; };
  }, [style]);

  function choose(next: Style) {
    setStyle(next);
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      // The selection still works for this tab.
    }
  }

  return (
    <VisualStyleContext.Provider value={style}>
      <div className="style-bar" role="group" aria-label="Visual style">
        <span className="style-label">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
            <rect x="2" y="3" width="20" height="14" rx="2" />
            <path d="M12 17v4M7 21h10" />
          </svg>
          Visual style
        </span>
        <div className="look-picker">
          <button type="button" aria-pressed={style === 'original'} onClick={() => choose('original')}>
            Original
          </button>
          <button type="button" aria-pressed={style === 'studio'} onClick={() => choose('studio')}>
            Studio
          </button>
        </div>
      </div>
      {children}
    </VisualStyleContext.Provider>
  );
}
