import { useEffect, useState } from 'react';
import type { CartItem } from '../lib/carts';
import { fetchSizeOptions, type SizeOption } from '../lib/fetchSizeOptions';

export type SizeRequests = Record<string, 'sending' | 'sent' | 'error'>;

interface Props {
  item: CartItem;
  requests: SizeRequests;
  sending: boolean;
  onRequest: (option: SizeOption) => void;
}

export function CartSizePanel({ item, requests, sending, onRequest }: Props) {
  const [attempt, setAttempt] = useState(0);
  const [options, setOptions] = useState<SizeOption[] | 'error'>();

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    void fetchSizeOptions({ variationId: item.variationId, signal }).then((result) => {
      if (signal.aborted) return;
      setOptions(
        result.status === 'ok'
          ? result.options.filter(
              (option) =>
                !option.isTriedOn &&
                option.variationId !== item.variationId &&
                option.size !== item.size,
            )
          : 'error',
      );
    });
    return () => controller.abort();
  }, [item.variationId, item.size, attempt]);

  return (
    <section className="cart-size-panel" aria-label={`Sizes for ${item.title}`}>
      <p>Current size {item.size}</p>
      {!options ? (
        <p role="status">Checking sizes…</p>
      ) : options === 'error' ? (
        <div role="alert">
          Couldn’t load sizes.{' '}
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              setOptions(undefined);
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          <div className="size-request-chips">
            {options.map((option) => {
              const status = requests[option.variationId];
              const unavailable = !(option.quantity > 0);
              return (
                <button
                  key={option.variationId}
                  type="button"
                  className="size-chip size-chip--btn"
                  disabled={unavailable || sending || status === 'sent'}
                  onClick={() => onRequest(option)}
                >
                  {status === 'sent'
                    ? `Requested ${option.size}`
                    : status === 'sending'
                      ? `Sending ${option.size}…`
                      : unavailable
                        ? `${option.size} unavailable`
                        : `Request ${option.size}`}
                </button>
              );
            })}
          </div>
          {!options.some((option) => option.quantity > 0) && (
            <p role="status">No other sizes available.</p>
          )}
          {options.map(({ variationId, size }) => {
            const status = requests[variationId];
            if (!status || status === 'sent') return null;
            return (
              <p
                key={variationId}
                className="size-request-status"
                role={status === 'error' ? 'alert' : 'status'}
              >
                {status === 'sending'
                  ? `Requesting size ${size}…`
                  : `Couldn’t request size ${size}. Try again.`}
              </p>
            );
          })}
        </>
      )}
    </section>
  );
}
