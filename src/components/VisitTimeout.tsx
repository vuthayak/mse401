import { useEffect, useId, useRef, useState } from 'react';
import { cartExpiresInMs } from '../lib/carts';

const WARNING_MS = 60_000;

interface VisitTimeoutProps {
  lastActivityAt: string;
  onStay: () => void;
}

export function VisitTimeout({ lastActivityAt, onStay }: VisitTimeoutProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [seconds, setSeconds] = useState(60);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current!;
    function update() {
      const remaining = cartExpiresInMs(lastActivityAt);
      if (!remaining) {
        if (dialog.open) dialog.close();
        return;
      }
      if (remaining > WARNING_MS) {
        timer.current = window.setTimeout(update, remaining - WARNING_MS);
        return;
      }
      setSeconds(Math.ceil(remaining / 1000));
      if (!dialog.open) dialog.showModal();
      timer.current = window.setTimeout(update, remaining % 1000 || 1000);
    }

    update();
    return () => {
      window.clearTimeout(timer.current);
      if (dialog.open) dialog.close();
    };
  }, [lastActivityAt]);

  function dismiss() {
    window.clearTimeout(timer.current);
    dialogRef.current?.close();
  }

  return (
    <dialog
      className="visit-timeout"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      ref={dialogRef}
      onCancel={dismiss}
    >
      <h2 id={titleId}>Still here?</h2>
      <p id={descriptionId}>
        This screen will reset and clear your items in {seconds}{' '}
        {seconds === 1 ? 'second' : 'seconds'}.
      </p>
      <button
        type="button"
        className="choice-btn"
        onClick={() => {
          dismiss();
          onStay();
        }}
      >
        I’m still here
      </button>
    </dialog>
  );
}
