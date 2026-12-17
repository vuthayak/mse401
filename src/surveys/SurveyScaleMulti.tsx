import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { VisitTimeout } from '../components/VisitTimeout';
import { useVisitRequests } from '../lib/useVisitRequests';
import { CartItemSelection } from '../components/CartItemSelection';
import { CartWaiting } from '../components/CartWaiting';
import { ProductHeader } from '../components/ProductHeader';
import {
  RecommenderScreen,
  sizeOptionsFromOutcome,
  type RecommenderState,
  type SizeOptionsState,
} from '../components/RecommenderScreen';
import { SaveStatus, type SaveOutcome } from '../components/SaveStatus';
import { ScaleAxisPanel } from '../components/ScaleAxisPanel';
import type { CartItem } from '../lib/carts';
import { fetchSizeOptions } from '../lib/fetchSizeOptions';
import { persistSurveyCResponse } from '../lib/persistSurvey';
import { fetchRecommendations } from '../lib/recommendItem';
import { resetSession } from '../lib/session';
import { useFittingRoomCart } from '../lib/useFittingRoomCart';
import { isOnline } from '../lib/withRetry';
import {
  SURVEY_A_AXES,
  cartItemToTryOnItem,
  isScaleRatingsComplete,
  type AttributeKey,
  type IntentDecision,
  type PartialScaleRatings,
  type ScaleRating,
  type ScaleRatings,
  type SurveyCResponse,
  type TryOnItem,
} from '../types/survey';

type SurveyStep = 'waiting' | 'items' | 'ratings' | 'result' | 'visit-complete';

interface SurveyScaleMultiProps {
  onNewVisit: () => void;
  fittingRoom: number;
}

function stepTitle(step: SurveyStep, showingRecommender: boolean): string {
  if (step === 'waiting') return 'Waiting for items — Survey';
  if (step === 'items') return 'Your items — Survey';
  if (step === 'ratings') return 'Rate attributes — Survey';
  if (step === 'visit-complete') return 'Visit complete — Survey';
  if (showingRecommender) return 'Recommendation — Survey';
  return 'Survey complete — Survey';
}

function stepAnnouncement(step: SurveyStep, showingRecommender: boolean): string {
  if (step === 'waiting') return 'Waiting for your items';
  if (step === 'items') return 'Select an item from your cart';
  if (step === 'ratings') return 'Rate this item';
  if (step === 'visit-complete') return 'Visit complete. Thank you.';
  if (showingRecommender) return 'Recommendation';
  return 'Survey complete';
}

function formatMissingHelp(missingLabels: string[]): string {
  if (missingLabels.length === 0) {
    return 'Either answer saves your feedback.';
  }
  if (missingLabels.length === 1) {
    return `Rate ${missingLabels[0]} before answering.`;
  }
  const head = missingLabels.slice(0, -1).join(', ');
  const last = missingLabels[missingLabels.length - 1];
  return `Rate ${head} and ${last} before answering.`;
}

export function SurveyScaleMulti({ onNewVisit, fittingRoom }: SurveyScaleMultiProps) {
  const {
    cart,
    status: cartStatus,
    error: cartError,
    reload: reloadCart,
    markItemStatus,
    finish,
    touchActivity,
  } = useFittingRoomCart(fittingRoom);

  const { requests, trackRequest, unchecked } = useVisitRequests(cart?.sessionToken);
  const [step, setStep] = useState<SurveyStep>('waiting');
  const [selection, setSelection] = useState<{
    cartId: string;
    itemId: string;
    product: TryOnItem;
  } | null>(null);
  const selectedItem = selection?.product;
  const [ratings, setRatings] = useState<PartialScaleRatings>({});
  const [response, setResponse] = useState<SurveyCResponse | null>(null);
  const [cartAction, setCartAction] = useState<
    'skipping' | 'finishing' | 'skip-error' | 'finish-error' | null
  >(null);
  const cartBusy = cartAction === 'skipping' || cartAction === 'finishing';
  const [saveOutcome, setSaveOutcome] = useState<SaveOutcome | null>(null);
  const saving = response !== null && saveOutcome === null;
  const [online, setOnline] = useState(isOnline);
  const [statusMessage, setStatusMessage] = useState('');
  const [recommender, setRecommender] = useState<RecommenderState | null>(null);
  const [sizeOptions, setSizeOptions] = useState<SizeOptionsState>({
    status: 'loading',
  });
  const stepHeadingRef = useRef<HTMLElement | null>(null);
  const activeCartId = useRef<string | null>(null);
  // Keep only the matching inputs for this visit. Never persist them on a shared iPad.
  const savedRatings = useRef(new Map<string, ScaleRatings>());
  // One lifetime for this item's save, retries, alternatives and size lookup.
  const itemRequest = useRef<AbortController | null>(null);

  const ratingsComplete = isScaleRatingsComplete(ratings);
  const missingLabels = SURVEY_A_AXES.filter((axis) => ratings[axis.key] === undefined).map(
    (axis) => axis.label,
  );
  const showingRecommender = recommender !== null;
  const cartActive =
    cart?.fittingRoom === fittingRoom &&
    cart.items.length > 0 &&
    cartStatus !== 'empty' &&
    cartStatus !== 'unavailable';
  const pendingItems = cart?.items.filter((item) => item.status === 'pending') ?? [];

  const clearItemFlow = () => {
    itemRequest.current?.abort();
    itemRequest.current = null;
    setSelection(null);
    setRatings({});
    setResponse(null);
    setSaveOutcome(null);
    setRecommender(null);
    setSizeOptions({ status: 'loading' });
  };

  // A background refresh can fail while the same cart is still present.
  // Clear answers only on actual removal or replacement, before painting.
  useLayoutEffect(() => {
    if (!cartActive || activeCartId.current !== cart.id) savedRatings.current.clear();
    if (cartActive && activeCartId.current && activeCartId.current !== cart.id) {
      // An acknowledgement from the last shopper does not transfer.
      clearItemFlow();
      activeCartId.current = null;
      onNewVisit();
      return;
    }
    if (step === 'visit-complete') return;

    if (!cartActive) {
      if (step !== 'waiting') {
        clearItemFlow();
        setStep('waiting');
      }
      return;
    }
    if (activeCartId.current !== cart.id) {
      activeCartId.current = cart.id;
      setCartAction(null);
    }
    if (
      selection &&
      (selection.cartId !== cart.id ||
        !cart.items.some(
          (item) => item.id === selection.itemId && item.variationId === selection.product.id,
        ))
    ) {
      clearItemFlow();
      setStep('items');
    } else if (step === 'waiting') {
      setStep('items');
    }
  }, [cartActive, cart, selection, step, onNewVisit]);

  useEffect(() => {
    document.title = stepTitle(step, showingRecommender);
  }, [step, showingRecommender]);

  useEffect(() => {
    setStatusMessage(stepAnnouncement(step, showingRecommender));
    const frame = requestAnimationFrame(() => {
      stepHeadingRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [step, showingRecommender]);

  useEffect(() => {
    const sync = () => setOnline(isOnline());
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  useLayoutEffect(
    () => () => {
      itemRequest.current?.abort();
      activeCartId.current = null;
    },
    [],
  );

  const handleItemSelect = (item: CartItem) => {
    if (!cartActive || cartBusy || itemRequest.current || item.status === 'skipped') return;
    touchActivity();
    setCartAction(null);
    setSelection({
      cartId: cart.id,
      itemId: item.id,
      product: cartItemToTryOnItem(item),
    });
    if (item.status === 'rated') {
      const controller = new AbortController();
      itemRequest.current = controller;
      const preferences = savedRatings.current.get(item.id) ?? null;
      void showRecommendations(item.variationId, preferences, controller.signal);
    } else {
      setStep('ratings');
    }
  };

  const handleSkip = async (item: CartItem) => {
    if (!cartActive || cartBusy) return;
    touchActivity();
    setCartAction('skipping');
    const ok = await markItemStatus(item.id, 'skipped').catch(() => false);
    if (activeCartId.current !== cart.id) return;
    setCartAction(ok ? null : 'skip-error');
  };

  const handleRating = (key: AttributeKey, value: ScaleRating) => {
    touchActivity();
    setRatings((prev) => ({ ...prev, [key]: value }));
  };

  const returnToItems = () => {
    clearItemFlow();
    setStep(cartActive ? 'items' : 'waiting');
  };

  const saveResponse = async (record: SurveyCResponse, signal: AbortSignal) => {
    if (!selection || signal.aborted) return;
    touchActivity();
    setSaveOutcome(null);

    // If only the cart update failed, the response is already committed.
    const outcome =
      saveOutcome?.status === 'cart-error'
        ? { status: 'saved' as const, recordId: record.id }
        : await persistSurveyCResponse(record, signal).catch(() => ({
            status: 'error' as const,
            message: 'Could not save response',
          }));

    if (signal.aborted) return;
    if (outcome.status !== 'saved') {
      setSaveOutcome(outcome);
      return;
    }

    const marked = await markItemStatus(selection.itemId, 'rated').catch(() => false);
    if (signal.aborted) return;
    if (!marked) {
      setSaveOutcome({ status: 'cart-error' });
      return;
    }

    const { fabric, fit, colour, price } = record;
    savedRatings.current.set(selection.itemId, { fabric, fit, colour, price });
    if (record.intent === 'YES') {
      returnToItems();
    } else {
      setSaveOutcome(outcome);
    }
  };

  const handleIntent = (decision: IntentDecision) => {
    if (!cartActive || !selectedItem || !isScaleRatingsComplete(ratings) || itemRequest.current)
      return;

    const record: SurveyCResponse = {
      id: crypto.randomUUID(),
      session_token: cart.sessionToken,
      selected_item: selectedItem.id,
      ...ratings,
      intent: decision,
    };
    const controller = new AbortController();
    itemRequest.current = controller;
    setResponse(record);

    if (decision === 'NO') {
      void showRecommendations(selectedItem.id, ratings, controller.signal);
    }
    void saveResponse(record, controller.signal);
  };

  const handleRetrySave = () => {
    if (!response || saving || !itemRequest.current) return;
    void saveResponse(response, itemRequest.current.signal);
  };

  const showRecommendations = async (
    selectedItemId: string,
    preferences: ScaleRatings | null,
    signal: AbortSignal,
  ) => {
    setRecommender({ status: 'loading' });
    setStep('result');
    void loadSizeOptions(selectedItemId, signal);
    const outcome = await fetchRecommendations({
      selectedItemId,
      ratings: preferences,
      signal,
    }).catch(() => ({
      status: 'error' as const,
      message: 'Could not load alternatives. Please ask an attendant.',
    }));

    if (signal.aborted) return;

    if (outcome.status === 'ok' && outcome.result.items.length > 0) {
      setRecommender({ status: 'ready', result: outcome.result, personalized: !!preferences });
      setStatusMessage(
        `${outcome.result.items.length} alternative${
          outcome.result.items.length === 1 ? '' : 's'
        } found`,
      );
      return;
    }

    setRecommender({
      status: 'empty',
      message:
        outcome.status === 'error'
          ? outcome.message
          : outcome.status === 'unavailable'
            ? 'Recommendations are not configured for this deployment.'
            : 'Nothing comparable is in stock at this store right now.',
    });
  };

  const loadSizeOptions = async (variationId: string, signal: AbortSignal) => {
    const outcome = await fetchSizeOptions({
      variationId,
      signal,
    }).catch(() => ({
      status: 'error' as const,
      message: 'Please ask an attendant',
    }));

    if (signal.aborted) return;
    setSizeOptions(sizeOptionsFromOutcome(outcome));
  };

  const handleFinishVisit = async () => {
    if (!cartActive || cartBusy) return;
    touchActivity();
    setCartAction('finishing');
    const ok = await finish().catch(() => false);
    if (activeCartId.current !== cart.id) return;
    if (!ok) {
      setCartAction('finish-error');
      return;
    }
    clearItemFlow();
    savedRatings.current.clear();
    resetSession();
    setStep('visit-complete');
  };

  return (
    <>
      <div className="visually-hidden" role="status" aria-atomic="true">
        {statusMessage}
      </div>
      {cartActive && step !== 'visit-complete' && (
        <VisitTimeout lastActivityAt={cart.lastActivityAt} onStay={() => touchActivity(true)} />
      )}
      {renderStep()}
    </>
  );

  function renderStep() {
    if (step === 'result' && cart && selectedItem && recommender) {
      return (
        <RecommenderScreen
          requests={requests}
          onRequested={trackRequest}
          originalItem={selectedItem}
          state={recommender}
          sizeOptions={sizeOptions}
          sessionToken={cart.sessionToken}
          fittingRoom={fittingRoom}
          saveOutcome={saveOutcome}
          saving={saving}
          onRetrySave={handleRetrySave}
          retryDisabled={!online}
          onStartOver={returnToItems}
          onActivity={touchActivity}
          startOverLabel={
            !response || pendingItems.some((item) => item.id !== selection?.itemId)
              ? 'Back to your items'
              : 'Done with this item'
          }
          stepHeadingRef={stepHeadingRef}
        />
      );
    }

    if (step === 'visit-complete') {
      return (
        <main id="main-content" className="survey-main visit-complete" tabIndex={-1}>
          <h1
            ref={(el) => {
              stepHeadingRef.current = el;
            }}
            className="item-selection-heading"
            tabIndex={-1}
          >
            Thanks for visiting
          </h1>
          <p className="item-selection-subheading" style={{ marginBottom: 24 }}>
            Fitting room {fittingRoom} is clear. An attendant can assign new items anytime.
          </p>
          <button
            type="button"
            onClick={onNewVisit}
            className="choice-btn"
            style={{ fontSize: 18 }}
          >
            Back to start
          </button>
        </main>
      );
    }

    if (step === 'waiting') {
      return (
        <main id="main-content" className="survey-main survey-main--fill" tabIndex={-1}>
          <CartWaiting
            fittingRoom={fittingRoom}
            status={cartStatus === 'ready' || cartStatus === 'empty' ? 'empty' : cartStatus}
            error={cartError}
            onRetry={reloadCart}
            headingRef={(el) => {
              stepHeadingRef.current = el;
            }}
          />
        </main>
      );
    }

    if (step === 'items' && cart) {
      return (
        <main id="main-content" className="survey-main survey-main--fill" tabIndex={-1}>
          {cartAction === 'skip-error' && <p role="alert">Could not skip this item. Try again.</p>}
          {cartAction === 'finish-error' && (
            <p role="alert">Could not finish your visit. Try again.</p>
          )}
          {cartAction === 'skipping' && <p role="status">Skipping item…</p>}
          <fieldset disabled={cartBusy} style={{ display: 'contents' }}>
            <CartItemSelection
              sessionToken={cart.sessionToken}
              fittingRoom={fittingRoom}
              onActivity={touchActivity}
              requests={requests}
              unchecked={unchecked}
              onRequested={trackRequest}
              items={cart.items}
              onSelect={handleItemSelect}
              onSkip={handleSkip}
              onDone={handleFinishVisit}
              finishing={cartAction === 'finishing'}
              headingRef={(el) => {
                stepHeadingRef.current = el;
              }}
            />
          </fieldset>
        </main>
      );
    }

    if (!selectedItem) return null;

    return (
      <main id="main-content" className="survey-main survey-feedback" tabIndex={-1}>
        <button
          type="button"
          className="text-btn feedback-back"
          disabled={response !== null}
          onClick={returnToItems}
        >
          Back to your items
        </button>
        <ProductHeader item={selectedItem} priceCad={selectedItem.unitPrice} />
        <div className="survey-scale-body">
          <h2
            ref={(el) => {
              stepHeadingRef.current = el;
            }}
            className="feedback-prompt"
            tabIndex={-1}
          >
            How was this item?
          </h2>
          <div className="scale-rows">
            {SURVEY_A_AXES.map((axis) => (
              <ScaleAxisPanel
                key={axis.key}
                axisKey={axis.key}
                value={ratings[axis.key]}
                disabled={response !== null}
                onSelect={(value) => handleRating(axis.key, value)}
              />
            ))}
          </div>
        </div>
        <section className="feedback-intent" aria-labelledby="intent-heading">
          <h2 id="intent-heading">Do you plan to buy this item today?</h2>
          <p id="feedback-help" className="feedback-help" role="status">
            {response ? 'You chose Yes.' : formatMissingHelp(missingLabels)}
          </p>
          <div className="intent-choices" role="group" aria-labelledby="intent-heading">
            {(['YES', 'NO'] as const).map((decision) => (
              <button
                key={decision}
                type="button"
                className="choice-btn"
                disabled={!ratingsComplete || response !== null}
                aria-describedby="feedback-help"
                onClick={() => handleIntent(decision)}
              >
                {decision === 'YES' ? 'Yes' : 'No'}{' '}
                <span className="intent-next">
                  {decision === 'YES' ? 'Back to your items' : 'See recommendations'}
                </span>
              </button>
            ))}
          </div>
          <SaveStatus
            outcome={saveOutcome}
            saving={saving}
            onRetry={handleRetrySave}
            retryDisabled={!online}
          />
        </section>
      </main>
    );
  }
}
