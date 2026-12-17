import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Hanger } from '../components/Hanger';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { getFittingRoom } from '../lib/fittingRoom';
import { SurveyScaleMulti } from './SurveyScaleMulti';
import './shopper.css';
import '../studio/shopper.css';

export function SurveyC() {
  const [params] = useSearchParams();
  const room = getFittingRoom(params);
  return <RoomVisit key={room} room={room} kiosk={params.has('room')} />;
}

function RoomVisit({ room, kiosk }: { room: number; kiosk: boolean }) {
  const [acknowledged, setAcknowledged] = useState(false);
  useEffect(() => {
    if (!acknowledged) document.title = 'Before you start — Fitting room ' + room;
  }, [acknowledged, room]);

  return (
    <div className="app-shell shopper">
      <a
        href="#main-content"
        className="skip-link"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        Skip to main content
      </a>
      <header className="room-bar">
        <span>
          <Hanger />
          Fitting room {room}
        </span>
        {!kiosk && <Link to="/">All views</Link>}
      </header>
      {acknowledged ? (
        <SurveyScaleMulti fittingRoom={room} onNewVisit={() => setAcknowledged(false)} />
      ) : (
        <PrivacyNotice onAcknowledge={() => setAcknowledged(true)} />
      )}
    </div>
  );
}
