interface PrivacyNoticeProps {
  onAcknowledge: () => void;
}

export function PrivacyNotice({ onAcknowledge }: PrivacyNoticeProps) {
  return (
    <main id="main-content" className="survey-main visit-intro" tabIndex={-1}>
      <h1>Before you start</h1>
      <p className="visit-intro-lead">
        Request another size or rate items for recommendations. Feedback is optional.
      </p>
      <div className="notice-details">
        <p>
          <strong>Your visit</strong>
          We record your room, items, sizes and visit times under a temporary ID. Staff see your
          room and any items you request.
        </p>
        <p>
          <strong>Your feedback</strong>
          If you rate an item, we save your ratings and purchase plans. This helps the store
          understand its products and suggest alternatives in stock.
        </p>
      </div>
      <p>We don’t ask for your name, contact details or photos.</p>
      <button type="button" className="choice-btn" onClick={onAcknowledge}>
        I understand, show my items
      </button>
    </main>
  );
}
