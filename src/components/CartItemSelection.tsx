import { useState } from 'react';
import { CartSizePanel, type SizeRequests } from './CartSizePanel';
import { persistItemRequest } from '../lib/itemRequests';
import type { SizeOption } from '../lib/fetchSizeOptions';
import type { SentRequest, ShopperRequest } from '../lib/useVisitRequests';
import type { CartItem } from '../lib/carts';
import { catalogImageUrl } from '../lib/catalogImage';

interface CartItemSelectionProps {
  requests: ShopperRequest[];
  unchecked?: boolean;
  onRequested: (request: SentRequest) => void;
  items: CartItem[];
  sessionToken: string;
  fittingRoom: number;
  onActivity: () => void;
  onSelect: (item: CartItem) => void;
  onSkip: (item: CartItem) => void;
  onDone: () => void;
  headingRef?: (el: HTMLHeadingElement | null) => void;
  finishing?: boolean;
}

const price = new Intl.NumberFormat('en-CA', {
  style: 'currency',
  currency: 'CAD',
});

export function CartItemSelection(props: CartItemSelectionProps) {
  return <VisitItems key={props.sessionToken} {...props} />;
}

function VisitItems({
  sessionToken,
  fittingRoom,
  onActivity,
  requests: visitRequests,
  unchecked = false,
  onRequested,
  items,
  onSelect,
  onSkip,
  onDone,
  headingRef,
  finishing = false,
}: CartItemSelectionProps) {
  const [confirmFinish, setConfirmFinish] = useState(false);
  const waiting = visitRequests.filter((r) => r.status === 'pending').length;
  const [expanded, setExpanded] = useState<string>();
  const [attempts, setAttempts] = useState<SizeRequests>({});
  const requests: SizeRequests = { ...attempts };
  for (const sent of visitRequests) requests[sent.variationId] = 'sent';
  const sending = Object.values(attempts).includes('sending');
  const guidance = items.some((item) => item.status === 'pending')
    ? 'Give feedback to see recommendations. You can request another size anytime.'
    : items.some((item) => item.status === 'rated')
      ? 'View recommendations for any rated item or request another size.'
      : 'You can still request another size before you finish.';

  async function request(item: CartItem, option: SizeOption) {
    const { variationId, size } = option;
    if (sending || requests[variationId] === 'sent') return;
    onActivity();
    setConfirmFinish(false);
    setAttempts((prev) => ({ ...prev, [variationId]: 'sending' }));
    const result = await persistItemRequest({
      sessionToken,
      fittingRoom,
      sourceSurveyItemId: item.variationId,
      variationId,
      size,
      requestKind: 'size_swap',
    }).catch(() => ({ status: 'error' as const }));
    if (result.status === 'saved') {
      onRequested({
        sourceSurveyItemId: item.variationId,
        variationId,
        size,
        title: item.title,
        requestKind: 'size_swap',
      });
    }
    setAttempts((prev) => ({
      ...prev,
      [variationId]: result.status === 'saved' ? 'sent' : 'error',
    }));
  }

  return (
    <div className="item-selection cart-item-selection">
      <div className="item-selection-header">
        <h1 ref={headingRef} className="item-selection-heading" tabIndex={-1}>
          Your items
        </h1>
        <p className="item-selection-subheading">{guidance}</p>
      </div>

      <div className="item-selection-list">
        {items.map((item) => {
          const open = expanded === item.id;
          return (
            <article key={item.id} className="cart-item-row" aria-label={item.title}>
              <div className="cart-item-select">
                <CartItemContent item={item} imageUrl={catalogImageUrl(item.imagePath)} />
              </div>
              <div className="cart-item-actions">
                <button
                  type="button"
                  className="choice-btn cart-item-size"
                  aria-expanded={open}
                  aria-describedby={`item-${item.id}`}
                  disabled={sending}
                  onClick={() => {
                    onActivity();
                    setExpanded(open ? undefined : item.id);
                  }}
                >
                  Another size
                </button>
                {item.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      className="text-btn cart-item-feedback"
                      aria-label={`Give feedback on ${item.title}`}
                      disabled={sending}
                      onClick={() => onSelect(item)}
                    >
                      Give feedback
                    </button>
                    <button
                      type="button"
                      className="text-btn cart-item-skip"
                      aria-describedby={`item-${item.id}`}
                      disabled={sending}
                      onClick={() => onSkip(item)}
                    >
                      Skip
                    </button>
                  </>
                )}
                {item.status === 'rated' && (
                  <button
                    type="button"
                    className="text-btn cart-item-recommendations"
                    aria-describedby={`item-${item.id}`}
                    disabled={sending}
                    onClick={() => onSelect(item)}
                  >
                    View recommendations
                  </button>
                )}
              </div>
              {visitRequests
                .filter((r) => r.sourceSurveyItemId === item.variationId)
                .map((r) => (
                  <p className="receipt" key={r.variationId} role="status">
                    {r.requestKind === 'recommendation' && (r.title ?? 'Alternative') + ' · '}
                    Size {r.size}{' '}
                    {r.status === 'pending'
                      ? 'requested. Waiting for staff.'
                      : r.status === 'fulfilled'
                        ? 'delivered.'
                        : 'is out of stock.'}
                  </p>
                ))}
              {open && (
                <CartSizePanel
                  key={item.variationId}
                  item={item}
                  requests={requests}
                  sending={sending}
                  onRequest={(option) => request(item, option)}
                />
              )}
            </article>
          );
        })}
      </div>

      {confirmFinish && (waiting > 0 || unchecked) ? (
        <div className="finish-warning" role="group" aria-labelledby="finish-question">
          <p id="finish-question" role="alert">
            {waiting
              ? `${waiting === 1 ? 'One request is' : waiting + ' requests are'} still waiting.`
              : 'We couldn’t check your requests.'}{' '}
            Ending your visit removes any open requests from the staff queue.
          </p>
          <button
            type="button"
            className="choice-btn"
            autoFocus
            onClick={() => setConfirmFinish(false)}
          >
            Keep waiting
          </button>
          <button
            type="button"
            className="text-btn"
            disabled={sending || finishing}
            onClick={onDone}
          >
            End visit
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="choice-btn finish-visit"
          disabled={finishing || sending}
          onClick={() => {
            if (waiting || unchecked) {
              onActivity();
              setConfirmFinish(true);
            } else onDone();
          }}
        >
          {finishing ? 'Finishing…' : "I'm done"}
        </button>
      )}
    </div>
  );
}

function CartItemContent({ item, imageUrl }: { item: CartItem; imageUrl: string }) {
  return (
    <>
      <div className="item-selection-thumb" aria-hidden="true">
        {imageUrl ? (
          <img src={imageUrl} alt="" className="item-selection-thumb-img" />
        ) : (
          <span className="item-selection-thumb-text">No photo</span>
        )}
      </div>
      <div className="item-selection-text">
        <span className="item-selection-title" id={`item-${item.id}`}>
          {item.title}
        </span>
        <span className="item-selection-tagline">
          {item.brand} · {item.colorLabel} · Size {item.size}
        </span>
        <span className="cart-item-price">
          {price.format(item.unitPrice)} CAD
          {item.status !== 'pending' && (
            <span className="cart-item-status">
              {item.status === 'rated' ? 'Rated' : 'Skipped'}
            </span>
          )}
        </span>
      </div>
    </>
  );
}
