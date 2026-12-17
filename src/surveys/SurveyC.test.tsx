import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCart, makeCartItem } from '../test/fixtures';
import { renderWithProviders } from '../test/renderWithProviders';
import { SurveyC } from './SurveyC';
import type { FittingRoomCartStatus, UseFittingRoomCartResult } from '../lib/useFittingRoomCart';

vi.mock('motion/react', async () => import('../test/mocks/motion'));

const yesName = 'Yes Back to your items';
const noName = 'No See recommendations';

const cartHook = {
  cart: makeCart({
    sessionToken: 'anon-session-token',
    items: [
      makeCartItem({
        id: 'cart-item-1',
        variationId: 'nike-windrunner-black-m',
        title: 'Nike Windrunner Windbreaker',
        status: 'pending',
      }),
    ],
  }),
  status: 'ready' as FittingRoomCartStatus,
  error: null as string | null,
  reload: vi.fn(),
  markItemStatus: vi.fn<UseFittingRoomCartResult['markItemStatus']>(),
  finish: vi.fn(async () => true),
  touchActivity: vi.fn(),
};

vi.mock('../lib/useFittingRoomCart', () => ({
  useFittingRoomCart: () => cartHook,
}));

const persistSurveyCResponse = vi.fn();
const fetchRecommendations = vi.fn();
const fetchSizeOptions = vi.fn();
const persistItemRequest = vi.fn();
const isOnline = vi.fn(() => true);

vi.mock('../lib/persistSurvey', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/persistSurvey')>();
  return {
    ...actual,
    persistSurveyCResponse: (...args: unknown[]) =>
      persistSurveyCResponse(...args),
  };
});

vi.mock('../lib/recommendItem', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/recommendItem')>();
  return {
    ...actual,
    fetchRecommendations: (...args: unknown[]) => fetchRecommendations(...args),
  };
});

vi.mock('../lib/fetchSizeOptions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/fetchSizeOptions')>();
  return {
    ...actual,
    fetchSizeOptions: (...args: unknown[]) => fetchSizeOptions(...args),
  };
});

vi.mock('../lib/itemRequests', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/itemRequests')>();
  return {
    ...actual,
    persistItemRequest: (...args: unknown[]) => persistItemRequest(...args),
  };
});

vi.mock('../lib/withRetry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/withRetry')>();
  return {
    ...actual,
    isOnline: () => isOnline(),
  };
});

const recommendationResult = {
  currentItem: {
    itemId: 'nike-windrunner-black-m',
    title: 'Nike Windrunner Windbreaker',
    brand: 'Nike',
    size: 'M',
    price: 120,
    imagePath: 'items/nike-windbreaker.png',
  },
  items: [
    {
      itemId: 'essential-zip-hoodie-black-m',
      styleId: 'essential-zip-hoodie',
      title: 'Essential Full-Zip Hoodie',
      brand: 'Uniqlo',
      size: 'M',
      colorLabel: 'Black',
      materialLabel: 'Fleece',
      apparelType: 'Hoodies',
      price: 59,
      imagePath: 'items/black-zip-hoodie.png',
      reasons: ['Similar fit'],
      matchedRules: [],
      inStock: 3,
    },
    {
      itemId: 'waterloo-zip-hoodie-heather-grey-m',
      styleId: 'waterloo-zip-hoodie',
      title: 'University of Waterloo Zip Hoodie',
      brand: 'UW',
      size: 'M',
      colorLabel: 'Heather Grey',
      materialLabel: 'Fleece',
      apparelType: 'Hoodies',
      price: 70,
      imagePath: 'items/waterloo-hoodie.png',
      reasons: ['Campus favourite'],
      matchedRules: [],
      inStock: 2,
    },
    {
      itemId: 'adidas-santiago-track-colourblock-navy-m',
      styleId: 'adidas-santiago-track',
      title: 'Adidas Santiago Track Jacket',
      brand: 'Adidas',
      size: 'M',
      colorLabel: 'Navy',
      materialLabel: 'Polyester',
      apparelType: 'Jackets',
      price: 90,
      imagePath: 'items/adidas-track-jacket.png',
      reasons: ['Similar layering'],
      matchedRules: [],
      inStock: 1,
    },
  ],
  strategy: 'heuristic' as const,
  latencyMs: 12,
};

async function acknowledgePrivacy(
  user: ReturnType<typeof userEvent.setup>,
) {
  await user.click(screen.getByRole('button', { name: 'I understand, show my items' }));
  expect(await screen.findByText('Your items')).toBeInTheDocument();
}

async function rateAllAxes(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Fabric: Love it' }));
  await user.click(screen.getByRole('button', { name: 'Fit: Just right' }));
  await user.click(
    screen.getByRole('button', { name: 'Colour: Love it' }),
  );
  await user.click(screen.getByRole('button', { name: 'Price: Great value' }));
}

async function selectItemAndRate(
  user: ReturnType<typeof userEvent.setup>,
) {
  await acknowledgePrivacy(user);
  await user.click(
    screen.getByRole('button', { name: /Nike Windrunner Windbreaker/i }),
  );
  expect(
    await screen.findByText('How was this item?'),
  ).toBeInTheDocument();
  await rateAllAxes(user);
  expect(await screen.findByText('Do you plan to buy this item today?')).toBeInTheDocument();
}

function pendingSave() {
  let finish!: () => void;
  persistSurveyCResponse.mockReturnValueOnce(new Promise((resolve) => {
    finish = () => resolve({ status: 'saved', recordId: 'resp-1' });
  }));
  return finish;
}

beforeEach(() => {
  vi.clearAllMocks();
  cartHook.cart = makeCart({
    sessionToken: 'anon-session-token',
    items: [
      makeCartItem({
        id: 'cart-item-1',
        variationId: 'nike-windrunner-black-m',
        title: 'Nike Windrunner Windbreaker',
        status: 'pending',
      }),
    ],
  });
  cartHook.status = 'ready';
  cartHook.error = null;
  cartHook.finish.mockResolvedValue(true);
  cartHook.markItemStatus.mockImplementation(async (id, status) => {
    cartHook.cart = {
      ...cartHook.cart,
      items: cartHook.cart.items.map((item) => item.id === id ? { ...item, status } : item),
    };
    return true;
  });
  isOnline.mockReturnValue(true);
  persistSurveyCResponse.mockResolvedValue({
    status: 'saved',
    recordId: 'resp-1',
  });
  fetchRecommendations.mockResolvedValue({
    status: 'ok',
    result: recommendationResult,
  });
  fetchSizeOptions.mockResolvedValue({
    status: 'ok',
    options: [
      {
        variationId: 'nike-windrunner-black-s',
        size: 'S',
        sizeOrder: 2,
        unitPrice: 120,
        imagePath: 'items/nike-windbreaker.png',
        title: 'Nike Windrunner Windbreaker',
        brand: 'Nike',
        colorLabel: 'Black',
        isTriedOn: false,
        quantity: 2,
      },
      {
        variationId: 'nike-windrunner-black-m',
        size: 'M',
        sizeOrder: 3,
        unitPrice: 120,
        imagePath: 'items/nike-windbreaker.png',
        title: 'Nike Windrunner Windbreaker',
        brand: 'Nike',
        colorLabel: 'Black',
        isTriedOn: true,
        quantity: 4,
      },
      {
        variationId: 'nike-windrunner-black-xl',
        size: 'XL',
        sizeOrder: 5,
        unitPrice: 120,
        imagePath: 'items/nike-windbreaker.png',
        title: 'Nike Windrunner Windbreaker',
        brand: 'Nike',
        colorLabel: 'Black',
        isTriedOn: false,
        quantity: 0,
      },
    ],
  });
  persistItemRequest.mockResolvedValue({ status: 'saved', recordId: 'req-1' });
});

describe('NFR-01 (Built) - privacy gate and anonymous session', () => {
  it('blocks the survey until the privacy notice is acknowledged', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SurveyC />, { route: '/survey-c' });

    expect(
      screen.getByRole('heading', { name: 'Before you start' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/rate items for recommendations/i)).toBeVisible();
    expect(screen.queryByText('Your items')).not.toBeInTheDocument();

    await acknowledgePrivacy(user);
    expect(screen.getByText(/Give feedback to see recommendations/i)).toBeVisible();
    expect(screen.queryByRole('button', { name: /View recommendations/i })).toBeNull();
    expect(
      screen.getByText('Fitting room 2'),
    ).toBeInTheDocument();
  });
});

describe('FR-04a (Survey MVP built) - rate item attributes', () => {
  it('requires fabric, fit, colour, and price before either answer is enabled', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await acknowledgePrivacy(user);
    await user.click(
      screen.getByRole('button', { name: /Nike Windrunner Windbreaker/i }),
    );

    const yesBtn = await screen.findByRole('button', { name: yesName });
    const noBtn = screen.getByRole('button', { name: noName });
    const expectCaptionsVisible = () => {
      expect(within(yesBtn).getByText('Back to your items')).toBeVisible();
      expect(within(noBtn).getByText('See recommendations')).toBeVisible();
    };
    expect(yesBtn).toBeDisabled();
    expect(noBtn).toBeDisabled();
    expectCaptionsVisible();
    expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(20);
    expect(screen.getByText('$120.00 CAD')).toBeInTheDocument();
    expect(screen.getByText(/Rate Fabric/i)).toBeInTheDocument();

    await rateAllAxes(user);
    expect(yesBtn).toBeEnabled();
    expect(noBtn).toBeEnabled();
    expectCaptionsVisible();
    expect(fetchRecommendations).not.toHaveBeenCalled();
    expect(screen.getByText('Either answer saves your feedback.')).toBeVisible();
  });
});

describe('FR-04b (Survey MVP built) - capture purchase intent', () => {
  it('persists ratings and YES intent together', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);

    await user.click(
      screen.getByRole('button', { name: yesName }),
    );

    await waitFor(() => {
      expect(persistSurveyCResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          fabric: 5,
          fit: 3,
          colour: 5,
          price: 5,
          intent: 'YES',
          selected_item: 'nike-windrunner-black-m',
          session_token: 'anon-session-token',
        }),
        expect.any(AbortSignal),
      );
    });
  });
});

describe('FR-01a (Built) - dislike/rejection triggers recommendations', () => {
  it('loads recommendations after a NO purchase intent', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);

    await user.click(
      screen.getByRole('button', {
        name: noName,
      }),
    );

    await waitFor(() => {
      expect(fetchRecommendations).toHaveBeenCalled();
    });
    expect(
      await screen.findByText(/You might also like/i),
    ).toBeInTheDocument();
  });
});

describe('FR-01b (MVP built) - up to 3 recommendations', () => {
  it('requests alternatives by variation and ratings and renders the three ranked cards', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(
      screen.getByRole('button', {
        name: noName,
      }),
    );

    await waitFor(() => {
      expect(fetchRecommendations).toHaveBeenCalled();
    });
    expect(fetchRecommendations).toHaveBeenCalledExactlyOnceWith({
      selectedItemId: 'nike-windrunner-black-m',
      ratings: { fabric: 5, fit: 3, colour: 5, price: 5 },
      signal: expect.any(AbortSignal),
    });
    expect(await screen.findByText('Option 1')).toBeInTheDocument();
    expect(screen.getByText('Option 2')).toBeInTheDocument();
    expect(screen.getByText('Option 3')).toBeInTheDocument();
    expect(screen.queryByText('Option 4')).not.toBeInTheDocument();
  });
});

describe('FR-01c (Almost complete) - in-stock recommendations only', () => {
  it('shows in-stock counts on cards and the empty in-stock message', async () => {
    const user = userEvent.setup();
    fetchRecommendations.mockResolvedValueOnce({
      status: 'ok',
      result: { ...recommendationResult, items: [] },
    });
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(
      screen.getByRole('button', {
        name: noName,
      }),
    );

    expect(
      await screen.findByText(
        /Nothing comparable is in stock at this store right now/i,
      ),
    ).toBeInTheDocument();
  });

  it('shows stock counts when alternatives are returned', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(
      screen.getByRole('button', {
        name: noName,
      }),
    );

    expect(await screen.findByText(/3 in stock now/i)).toBeInTheDocument();
  });

  it.todo(
    'verifies server-side filtering against live inventory rather than mock stock counts',
  );
});

describe('FR-01d (MVP built) - display recommendations on tablet', () => {
  it('shows the recommendation screen after the intent tap with no further shopper action', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(
      screen.getByRole('button', {
        name: noName,
      }),
    );

    expect(
      await screen.findByText(/You might also like/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });
});

describe('View recommendations from the cart', () => {
  it('uses the item and size alone when a reloaded cart has no ratings in memory', async () => {
    const user = userEvent.setup();
    const view = renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(screen.getByRole('button', { name: yesName }));
    expect(await screen.findByText('Rated')).toBeVisible();
    view.unmount();

    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await acknowledgePrivacy(user);
    await user.click(screen.getByRole('button', { name: 'View recommendations' }));
    expect(await screen.findByText(/based on the item and size only/i)).toBeVisible();
    expect(fetchRecommendations).toHaveBeenCalledExactlyOnceWith({
      selectedItemId: 'nike-windrunner-black-m', ratings: null, signal: expect.any(AbortSignal),
    });
    expect(screen.queryByText('Feedback saved.')).toBeNull();
    expect(persistSurveyCResponse).toHaveBeenCalledOnce();
    expect(cartHook.markItemStatus).toHaveBeenCalledOnce();
  });

  it('uses the original ratings for each garment after two Yes answers without resubmitting', async () => {
    const user = userEvent.setup();
    const jacket = makeCartItem({
      id: 'cart-item-2',
      variationId: 'adidas-santiago-track-colourblock-navy-m',
      title: 'Adidas Santiago Track Jacket',
    });
    cartHook.cart.items.push(jacket);
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(screen.getByRole('button', { name: yesName }));
    await user.click(await screen.findByRole('button', { name: /Give feedback on Adidas/i }));
    for (const name of ['Fabric: Like it', 'Fit: A bit loose', 'Colour: Neutral', 'Price: Too high']) {
      await user.click(screen.getByRole('button', { name }));
    }
    await user.click(screen.getByRole('button', { name: yesName }));
    expect(fetchRecommendations).not.toHaveBeenCalled();

    for (const [item, ratings] of [
      [cartHook.cart.items[0], { fabric: 5, fit: 3, colour: 5, price: 5 }],
      [jacket, { fabric: 4, fit: 2, colour: 3, price: 1 }],
    ] as const) {
      const row = within(await screen.findByRole('article', { name: item.title }));
      await user.click(row.getByRole('button', { name: /view recommendations/i }));
      expect(await screen.findByText('You might also like')).toBeVisible();
      expect(fetchRecommendations).toHaveBeenLastCalledWith({
        selectedItemId: item.variationId, ratings, signal: expect.any(AbortSignal),
      });
      await user.click(screen.getByRole('button', { name: 'Back to your items' }));
    }
    expect(await screen.findByText('Your items')).toBeVisible();
    expect(fetchRecommendations).toHaveBeenCalledTimes(2);
    expect(persistSurveyCResponse).toHaveBeenCalledTimes(2);
    expect(cartHook.markItemStatus).toHaveBeenCalledTimes(2);
  });

  it('refreshes stock after No and keeps a previously requested option disabled', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(screen.getByRole('button', { name: noName }));
    const request = { name: /Request the Essential Full-Zip Hoodie/i };
    await user.click(await screen.findByRole('button', request));
    expect(await screen.findByText('Request sent')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Done with this item' }));

    fetchRecommendations.mockResolvedValueOnce({
      status: 'ok',
      result: { ...recommendationResult, items: [{ ...recommendationResult.items[0], inStock: 7 }] },
    });
    await user.click(await screen.findByRole('button', { name: /view recommendations/i }));
    expect(await screen.findByText(/7 in stock now/i)).toBeVisible();
    expect(fetchRecommendations).toHaveBeenCalledTimes(2);
    expect(fetchRecommendations).toHaveBeenLastCalledWith({
      selectedItemId: 'nike-windrunner-black-m',
      ratings: { fabric: 5, fit: 3, colour: 5, price: 5 },
      signal: expect.any(AbortSignal),
    });
    expect(screen.getByRole('button', request)).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Back to your items' }));
    expect(await screen.findByText('Your items')).toBeVisible();
    expect(persistSurveyCResponse).toHaveBeenCalledOnce();
    expect(cartHook.markItemStatus).toHaveBeenCalledOnce();
    expect(persistItemRequest).toHaveBeenCalledOnce();
  });

  it('cancels a reopened lookup on room handoff and forgets the previous preferences', async () => {
    const user = userEvent.setup();
    const view = renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(screen.getByRole('button', { name: yesName }));
    fetchRecommendations.mockReturnValueOnce(new Promise(() => {}));
    await user.click(await screen.findByRole('button', { name: 'View recommendations' }));
    expect(await screen.findByText('Finding your alternatives')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Back to your items' })).toBeEnabled();

    cartHook.cart = makeCart({ id: 'next', sessionToken: 'next', items: cartHook.cart.items });
    view.rerender(<SurveyC />);
    expect(fetchRecommendations.mock.calls[0][0].signal.aborted).toBe(true);
    await acknowledgePrivacy(user);
    await user.click(screen.getByRole('button', { name: 'View recommendations' }));
    expect(fetchRecommendations.mock.calls[1][0].ratings).toBeNull();
  });
});

describe('FR-06 (Built) - end session from tablet', () => {
  it('keeps the cart usable after failed skip and finish actions', async () => {
    const user = userEvent.setup();
    cartHook.markItemStatus.mockResolvedValueOnce(false);
    cartHook.finish.mockRejectedValueOnce(new Error('Connection lost'));
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await acknowledgePrivacy(user);
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not skip this item');
    const done = screen.getByRole('button', { name: "I'm done" });
    await user.click(done);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not finish your visit');
    expect(done).toBeEnabled();
    await user.click(done);
    expect(await screen.findByText('Thanks for visiting')).toBeInTheDocument();
  });

  it('ignores a late finish for a replaced cart', async () => {
    const user = userEvent.setup();
    let resolveFinish!: (ok: boolean) => void;
    cartHook.finish.mockReturnValueOnce(new Promise((resolve) => {
      resolveFinish = resolve;
    }));
    const view = renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await acknowledgePrivacy(user);
    await user.click(screen.getByRole('button', { name: "I'm done" }));
    expect(screen.getByRole('button', { name: 'Skip' })).toBeDisabled();
    cartHook.cart = makeCart({ id: 'cart-2' });
    view.rerender(<SurveyC />);
    await act(async () => resolveFinish(true));
    await acknowledgePrivacy(user);
    expect(screen.getByText('Your items')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Skip' })).toBeEnabled();
    expect(screen.queryByText('Thanks for visiting')).not.toBeInTheDocument();
  });

  it('finishes the cart and requires a new acknowledgement for the next shopper', async () => {
    const user = userEvent.setup();
    const view = renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await acknowledgePrivacy(user);

    await user.click(screen.getByRole('button', { name: "I'm done" }));
    await waitFor(() => {
      expect(cartHook.finish).toHaveBeenCalled();
    });
    expect(
      await screen.findByRole('heading', { name: 'Thanks for visiting' }),
    ).toBeInTheDocument();
    cartHook.cart = makeCart({ id: 'cart-next' });
    view.rerender(<SurveyC />);
    expect(await screen.findByText('Before you start')).toBeInTheDocument();
    await acknowledgePrivacy(user);
    expect(screen.getByText('Your items')).toBeInTheDocument();
  });
});

describe('FR-07 (Almost complete) - request a different size', () => {
  it('persists a size_swap request and blocks out-of-stock sizes', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(
      screen.getByRole('button', {
        name: noName,
      }),
    );

    expect(
      await screen.findByRole('heading', { name: 'Need a different size?' }),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Size XL, out of stock'),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: /Request size S of Nike Windrunner Windbreaker/i,
      }),
    );

    await waitFor(() => {
      expect(persistItemRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          requestKind: 'size_swap',
          size: 'S',
          variationId: 'nike-windrunner-black-s',
        }),
      );
    });
  });

  it('sends directly from the cart, keeps the receipt on return and protects open deliveries', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SurveyC />, { route: '/survey-c?room=2' });
    await acknowledgePrivacy(user);
    expect(screen.queryByText('All views')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Another size' }));
    await user.click(await screen.findByRole('button', { name: 'Request S' }));
    expect(persistItemRequest).toHaveBeenCalledExactlyOnceWith({
      sessionToken: 'anon-session-token', sourceSurveyItemId: 'nike-windrunner-black-m',
      fittingRoom: 2, variationId: 'nike-windrunner-black-s', size: 'S', requestKind: 'size_swap',
    });
    expect(persistSurveyCResponse).not.toHaveBeenCalled();
    expect(cartHook.markItemStatus).not.toHaveBeenCalled();
    expect(fetchRecommendations).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /Give feedback on Nike/i }));
    await user.click(screen.getByRole('button', { name: 'Back to your items' }));
    expect(await screen.findByText(/Size S requested. Waiting for staff/i)).toBeVisible();
    await user.click(screen.getByRole('button', { name: "I'm done" }));
    expect(await screen.findByRole('alert')).toHaveTextContent('One request is still waiting');
    expect(cartHook.finish).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Keep waiting' }));
    expect(screen.queryByText('End visit')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "I'm done" }));
    await user.click(screen.getByRole('button', { name: 'End visit' }));
    expect(cartHook.finish).toHaveBeenCalledOnce();
  });
});

describe('NFR-04 (Built) - accessible survey controls', () => {
  it('exposes editable ratings and allows leaving without submitting', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await acknowledgePrivacy(user);
    await user.click(
      screen.getByRole('button', { name: /Nike Windrunner Windbreaker/i }),
    );

    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByText('Just right')).toBeVisible();
    const fabric = screen.getByRole('button', { name: 'Fabric: Love it' });
    expect(fabric).toHaveAttribute('aria-pressed', 'false');
    await user.click(fabric);
    expect(fabric).toHaveAttribute('aria-pressed', 'true');

    const yesBtn = screen.getByRole('button', { name: yesName });
    expect(yesBtn).toHaveAttribute('aria-describedby');
    await rateAllAxes(user);
    await user.click(screen.getByRole('button', { name: 'Fabric: Neutral' }));
    expect(fabric).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: 'Back to your items' }));
    expect(await screen.findByText('Your items')).toBeInTheDocument();
    expect(persistSurveyCResponse).not.toHaveBeenCalled();
    expect(fetchRecommendations).not.toHaveBeenCalled();
    expect(cartHook.markItemStatus).not.toHaveBeenCalled();
  });
});

describe('NFR-07 - preserve ratings through interruptions', () => {
  it('displays alternatives and sizes while the NO save is pending', async () => {
    const user = userEvent.setup();
    const finish = pendingSave();
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(screen.getByRole('button', { name: noName }));

    expect(await screen.findByText('Option 1')).toBeInTheDocument();
    expect(screen.getByText('Need a different size?')).toBeInTheDocument();
    expect(screen.getByText('Saving your feedback…')).toBeInTheDocument();
    const done = screen.getByRole('button', { name: 'Done with this item' });
    expect(done).toBeDisabled();
    expect(cartHook.markItemStatus).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(done).toBeEnabled();
    await user.click(done);
    expect(await screen.findByText('Your items')).toBeInTheDocument();
    expect(cartHook.markItemStatus).toHaveBeenCalledExactlyOnceWith('cart-item-1', 'rated');
  });

  it.each(['error', 'skipped'])('preserves a YES response on %s and retries the same UUID', async (status) => {
    const user = userEvent.setup();
    persistSurveyCResponse.mockResolvedValueOnce({ status });
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(screen.getByRole('button', { name: yesName }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/saved/i)).not.toBeInTheDocument();
    expect(cartHook.markItemStatus).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Fabric: Love it' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back to your items' })).toBeDisabled();
    expect(screen.getByRole('button', { name: noName })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Retry save' }));

    expect(await screen.findByText('Your items')).toBeInTheDocument();
    expect(persistSurveyCResponse.mock.calls[1][0]).toEqual(persistSurveyCResponse.mock.calls[0][0]);
    expect(cartHook.markItemStatus).toHaveBeenCalledExactlyOnceWith('cart-item-1', 'rated');
    expect(fetchRecommendations).not.toHaveBeenCalled();
  });

  it('retries only the cart update when the response was committed', async () => {
    const user = userEvent.setup();
    cartHook.markItemStatus.mockResolvedValueOnce(false);
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(screen.getByRole('button', { name: yesName }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update your item');
    await user.click(screen.getByRole('button', { name: 'Retry save' }));
    expect(await screen.findByText('Your items')).toBeInTheDocument();
    expect(persistSurveyCResponse).toHaveBeenCalledOnce();
    expect(cartHook.markItemStatus).toHaveBeenCalledTimes(2);
  });

  it('keeps an answer through a refresh failure and ignores a late save after reassignment', async () => {
    const user = userEvent.setup();
    const finish = pendingSave();
    const view = renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(screen.getByRole('button', { name: noName }));
    cartHook.status = 'error';
    view.rerender(<SurveyC />);
    expect(screen.getByText('Saving your feedback…')).toBeInTheDocument();

    cartHook.cart = makeCart({ id: 'cart-2' });
    cartHook.status = 'ready';
    view.rerender(<SurveyC />);
    await acknowledgePrivacy(user);
    expect(await screen.findByText('Your items')).toBeInTheDocument();
    expect(persistSurveyCResponse.mock.calls[0][1].aborted).toBe(true);
    expect(fetchRecommendations.mock.calls[0][0].signal.aborted).toBe(true);
    expect(fetchSizeOptions.mock.calls[0][0].signal.aborted).toBe(true);
    await act(async () => finish());
    expect(cartHook.markItemStatus).not.toHaveBeenCalled();
    expect(screen.getByText('Your items')).toBeInTheDocument();
  });

  it('keeps size requests available when alternatives fail and never confirms a skipped request', async () => {
    const user = userEvent.setup();
    fetchRecommendations.mockRejectedValueOnce(new Error('Connection failed'));
    persistItemRequest.mockResolvedValueOnce({ status: 'skipped', reason: 'not_configured' });
    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(screen.getByRole('button', { name: noName }));
    expect(await screen.findByText('No alternatives available')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Request size S of Nike/i }));
    expect(await screen.findByText('Try again')).toBeInTheDocument();
    expect(screen.queryByText('Request sent')).not.toBeInTheDocument();
  });

  it('disables retry while offline and recovers on retry after a failed save', async () => {
    const user = userEvent.setup();
    persistSurveyCResponse
      .mockResolvedValueOnce({ status: 'error', message: 'network down' })
      .mockResolvedValueOnce({ status: 'saved', recordId: 'resp-2' });

    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);

    await user.click(
      screen.getByRole('button', {
        name: noName,
      }),
    );

    expect(
      await screen.findByText(/Could not save your feedback/i),
    ).toBeInTheDocument();

    isOnline.mockReturnValue(false);
    expect(cartHook.markItemStatus).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Done with this item' })).toBeDisabled();
    act(() => { window.dispatchEvent(new Event('offline')); });

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Waiting for network…' }),
      ).toBeDisabled();
    });

    isOnline.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('online')); });

    const retry = await screen.findByRole('button', { name: 'Retry save' });
    expect(retry).toBeEnabled();
    await user.click(retry);

    await waitFor(() => {
      expect(persistSurveyCResponse).toHaveBeenCalledTimes(2);
    });
    expect(persistSurveyCResponse.mock.calls[1][0]).toEqual(persistSurveyCResponse.mock.calls[0][0]);
    expect(cartHook.markItemStatus).toHaveBeenCalledExactlyOnceWith('cart-item-1', 'rated');
    expect(fetchRecommendations).toHaveBeenCalledOnce();
    expect(fetchSizeOptions).toHaveBeenCalledOnce();
  });

  it('forgets in-memory answers when the kiosk survey is closed', async () => {
    const user = userEvent.setup();
    persistSurveyCResponse.mockRejectedValueOnce(new Error('Offline'));
    const view = renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await selectItemAndRate(user);
    await user.click(screen.getByRole('button', { name: yesName }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    view.unmount();

    renderWithProviders(<SurveyC />, { route: '/survey-c' });
    await acknowledgePrivacy(user);
    await user.click(screen.getByRole('button', { name: /Nike Windrunner Windbreaker/i }));
    expect(screen.getByRole('button', { name: yesName })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Retry save' })).not.toBeInTheDocument();
    expect(persistSurveyCResponse).toHaveBeenCalledOnce();
  });
});

describe('NFR-02 (Not started) - tablet interactivity within 3 seconds', () => {
  it.todo(
    'The tablet UI is fully interactive within 3 seconds on a 10 Mbps connection, confirmed across repeated test runs.',
  );
});
