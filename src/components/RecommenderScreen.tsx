import { useCallback, useEffect, useState, type Ref } from 'react';
import type { SentRequest, ShopperRequest } from '../lib/useVisitRequests';
import { ProductHeader } from './ProductHeader';
import { RequestItemButton, type RequestButtonStatus } from './RequestItemButton';
import { SaveStatus, type SaveOutcome } from './SaveStatus';
import { SizeRequestPanel } from './SizeRequestPanel';
import { catalogImageUrl } from '../lib/catalogImage';
import type { RecommendationResult, RecommendedItem } from '../lib/recommendItem';
import { persistItemRequest, type ItemRequestKind } from '../lib/itemRequests';
import { DEFAULT_FITTING_ROOM } from '../lib/fittingRoom';
import type { SizeOption, SizeOptionsOutcome } from '../lib/fetchSizeOptions';
import type { ProductDisplayItem, SurveyItem } from '../types/survey';

export type RecommenderState =
  | { status: 'loading' }
  | { status: 'ready'; result: RecommendationResult; personalized: boolean }
  | { status: 'empty'; message: string };

export type SizeOptionsState =
  | { status: 'loading' }
  | { status: 'ready'; options: SizeOption[] }
  | { status: 'empty' }
  | { status: 'unavailable' }
  | { status: 'error'; message: string };

interface CompletedRequest {
  title: string;
  size: string;
  requestKind: ItemRequestKind;
  imagePath: string;
  tagline: string;
}

/** Tried-on product for the recommender — needs id (selected_item) + title. */
export type RecommenderOriginalItem = Pick<ProductDisplayItem, 'id' | 'title'> &
  Partial<Pick<ProductDisplayItem, 'tagline' | 'imageUrl'>>;

interface RecommenderScreenProps {
  requests: ShopperRequest[];
  onRequested: (request: SentRequest) => void;
  originalItem: RecommenderOriginalItem;
  state: RecommenderState;
  sizeOptions: SizeOptionsState;
  sessionToken: string;
  /** Fitting room this kiosk is assigned to (1–5). */
  fittingRoom?: number;
  saveOutcome: SaveOutcome | null;
  saving?: boolean;
  onRetrySave?: () => void;
  retryDisabled?: boolean;
  onStartOver: () => void;
  /** Fires when the shopper requests an item. */
  onActivity?: () => void;
  /** Label for the return/reset button (default: Start Over). */
  startOverLabel?: string;
  stepHeadingRef?: Ref<HTMLElement | null>;
}

const priceFormatter = new Intl.NumberFormat('en-CA', {
  style: 'currency',
  currency: 'CAD',
  maximumFractionDigits: 2,
});

function useItemRequests(
  sessionToken: string,
  sourceSurveyItemId: string,
  fittingRoom: number,
  onRequested: (request: SentRequest) => void,
  onActivity?: () => void,
) {
  const [statuses, setStatuses] = useState<Record<string, RequestButtonStatus>>({});
  const [announce, setAnnounce] = useState('');
  const [completedRequest, setCompletedRequest] = useState<CompletedRequest | null>(null);

  const requestItem = useCallback(
    async (params: {
      variationId: string;
      size: string;
      requestKind: ItemRequestKind;
      title: string;
      imagePath: string;
      tagline: string;
    }) => {
      const { variationId, size, requestKind, title, imagePath, tagline } = params;
      onActivity?.();
      setAnnounce('');
      setStatuses((prev) => ({ ...prev, [variationId]: 'saving' }));
      const outcome = await persistItemRequest({
        sessionToken,
        sourceSurveyItemId,
        variationId,
        size,
        requestKind,
        fittingRoom,
      }).catch(() => ({ status: 'error' as const }));

      if (outcome.status === 'saved') {
        setStatuses((prev) => ({ ...prev, [variationId]: 'done' }));
        onRequested({ variationId, size, requestKind, title, sourceSurveyItemId });
        setCompletedRequest({ title, size, requestKind, imagePath, tagline });
        setAnnounce(`Request confirmed: ${title} in size ${size}.`);
        return;
      }

      setStatuses((prev) => ({ ...prev, [variationId]: 'error' }));
      setAnnounce(`Could not request ${title}. Try again.`);
    },
    [sessionToken, sourceSurveyItemId, fittingRoom, onActivity, onRequested],
  );

  return { statuses, announce, completedRequest, requestItem };
}

export function sizeOptionsFromOutcome(outcome: SizeOptionsOutcome): SizeOptionsState {
  if (outcome.status === 'ok') {
    return outcome.options.length > 0
      ? { status: 'ready', options: outcome.options }
      : { status: 'empty' };
  }
  if (outcome.status === 'unavailable') {
    return { status: 'unavailable' };
  }
  return { status: 'error', message: outcome.message };
}

export function RecommenderScreen({
  requests,
  onRequested,
  originalItem,
  state,
  sizeOptions,
  sessionToken,
  fittingRoom = DEFAULT_FITTING_ROOM,
  saveOutcome,
  saving = false,
  onRetrySave,
  retryDisabled,
  onStartOver,
  onActivity,
  startOverLabel = 'Start Over',
  stepHeadingRef,
}: RecommenderScreenProps) {
  const {
    statuses: attempts,
    announce,
    completedRequest,
    requestItem,
  } = useItemRequests(sessionToken, originalItem.id, fittingRoom, onRequested, onActivity);
  const statuses = { ...attempts };
  for (const sent of requests) statuses[sent.variationId] = 'done';
  const isConfirmed = completedRequest !== null;
  const requesting = Object.values(attempts).includes('saving');
  // Opening a rated item from the cart has no feedback save to wait for.
  const canLeave = !requesting && !saving && (!saveOutcome || saveOutcome.status === 'saved');

  useEffect(() => {
    document.title = isConfirmed ? 'Request confirmed — Survey' : 'Recommendation — Survey';
  }, [isConfirmed]);

  useEffect(() => {
    if (!isConfirmed) return;
    requestAnimationFrame(() => {
      const heading = typeof stepHeadingRef === 'function' ? null : stepHeadingRef?.current;
      heading?.focus();
    });
  }, [isConfirmed, stepHeadingRef]);

  return (
    <main id="main-content" className="survey-main survey-main--wide" tabIndex={-1}>
      <div className="visually-hidden" role="status">
        {announce}
      </div>
      <div className="recommender-header">
        <button
          type="button"
          className="text-btn feedback-back"
          disabled={!canLeave}
          onClick={onStartOver}
        >
          {startOverLabel}
        </button>

        <h1
          ref={(el) => {
            if (typeof stepHeadingRef === 'function') {
              stepHeadingRef(el);
            } else if (stepHeadingRef) {
              stepHeadingRef.current = el;
            }
          }}
          className="recommender-title"
          tabIndex={-1}
        >
          {isConfirmed
            ? 'Request sent'
            : state.status === 'loading'
              ? 'Finding your alternatives'
              : state.status === 'ready'
                ? 'You might also like'
                : 'No alternatives available'}
        </h1>
      </div>

      <SaveStatus
        outcome={saveOutcome}
        saving={saving}
        onRetry={onRetrySave}
        retryDisabled={retryDisabled}
      />

      {isConfirmed && completedRequest ? (
        <RequestConfirmation request={completedRequest} fittingRoom={fittingRoom} />
      ) : (
        <fieldset disabled={requesting} className="request-options">
          {state.status === 'ready' && !state.personalized && (
            <p className="recommender-note">
              These recommendations are based on the item and size only.
            </p>
          )}
          {sizeOptions.status === 'ready' && (
            <SizeRequestPanel
              options={sizeOptions.options}
              statuses={statuses}
              onRequest={(option) =>
                void requestItem({
                  variationId: option.variationId,
                  size: option.size,
                  requestKind: 'size_swap',
                  title: option.title,
                  imagePath: option.imagePath,
                  tagline: `${option.brand} · ${option.colorLabel}`,
                })
              }
            />
          )}

          {sizeOptions.status === 'error' && (
            <p className="recommender-note">
              Size options are unavailable right now. Please ask an attendant.
            </p>
          )}

          {state.status === 'loading' && <RecommenderSkeleton />}

          {state.status === 'empty' && (
            <div className="recommender-card survey-card">
              <p className="recommender-note">{state.message}</p>
            </div>
          )}

          {state.status === 'ready' && (
            <ul className="recommender-list">
              {state.result.items.map((item, index) => (
                <li key={item.itemId}>
                  <RecommendationCard
                    item={item}
                    rank={index + 1}
                    showRank={state.result.items.length > 1}
                    requestStatus={statuses[item.itemId] ?? 'idle'}
                    onRequest={() =>
                      void requestItem({
                        variationId: item.itemId,
                        size: item.size,
                        requestKind: 'recommendation',
                        title: item.title,
                        imagePath: item.imagePath,
                        tagline: `${item.brand} · ${item.colorLabel} · ${item.materialLabel}`,
                      })
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      )}
    </main>
  );
}

function RequestConfirmation({
  request,
  fittingRoom,
}: {
  request: CompletedRequest;
  fittingRoom: number;
}) {
  const productItem: SurveyItem = {
    id: 'requested',
    title: request.title,
    tagline: request.tagline,
    imageUrl: catalogImageUrl(request.imagePath),
  };

  const kindLabel =
    request.requestKind === 'size_swap'
      ? 'Different size of the item you tried on'
      : 'Recommended alternative';

  return (
    <section
      className="request-confirmation survey-card"
      aria-labelledby="request-confirmation-detail"
    >
      <p className="request-confirmation-kind">{kindLabel}</p>
      <ProductHeader
        item={productItem}

        headingLevel={2}
      />
      <p id="request-confirmation-detail" className="request-confirmation-detail">
        Size {request.size}
      </p>
      <p className="request-confirmation-note">
        Check your items for updates on delivery to room {fittingRoom}.
      </p>
    </section>
  );
}

function RecommendationCard({
  item,
  rank,
  showRank,
  requestStatus,
  onRequest,
}: {
  item: RecommendedItem;
  rank: number;
  showRank: boolean;
  requestStatus: RequestButtonStatus;
  onRequest: () => void;
}) {
  const productItem: SurveyItem = {
    id: item.itemId,
    title: item.title,
    tagline: `${item.brand} · ${item.colorLabel} · ${item.materialLabel}`,
    imageUrl: catalogImageUrl(item.imagePath),
  };

  return (
    <div className="recommender-card survey-card">
      {showRank && (
        <p className="recommender-rank">
          Option {rank}
          <span className="recommender-price">{priceFormatter.format(item.price)}</span>
        </p>
      )}
      <ProductHeader item={productItem} headingLevel={2} />
      <p className="recommender-meta">
        Size {item.size} · {showRank ? '' : `${priceFormatter.format(item.price)} · `}
        {item.inStock} in stock now
      </p>
      <ul className="recommender-reasons">
        {item.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <RequestItemButton
        status={requestStatus}
        onClick={onRequest}
        label={`Request the ${item.title} in size ${item.size}`}
      />
    </div>
  );
}

function RecommenderSkeleton() {
  return (
    <div className="recommender-skeleton-grid" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="recommender-card survey-card recommender-skeleton">
          <div className="recommender-skeleton-row">
            <span className="recommender-skeleton-thumb" />
            <span className="recommender-skeleton-lines">
              <span className="recommender-skeleton-line" />
              <span className="recommender-skeleton-line recommender-skeleton-line--short" />
            </span>
          </div>
          <span className="recommender-skeleton-line" />
          <span className="recommender-skeleton-line recommender-skeleton-line--short" />
        </div>
      ))}
    </div>
  );
}
