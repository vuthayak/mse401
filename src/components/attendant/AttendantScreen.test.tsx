import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCart, makeCartItem, makeRequest } from '../../test/fixtures';
import { renderWithProviders } from '../../test/renderWithProviders';
import { AttendantScreen } from './AttendantScreen';

vi.mock('motion/react', async () => {
  return import('../../test/mocks/motion');
});

const fetchRoomRequests = vi.fn();
const setRequestStatus = vi.fn();
const subscribeToRequests = vi.fn();
const fetchRoomCarts = vi.fn();
const clearRoomCart = vi.fn();
const assignCart = vi.fn();
const subscribeToCarts = vi.fn();
const fetchCatalogItems = vi.fn();

vi.mock('../../lib/attendantQueue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/attendantQueue')>();
  return {
    ...actual,
    fetchRoomRequests: (...args: unknown[]) => fetchRoomRequests(...args),
    setRequestStatus: (...args: unknown[]) => setRequestStatus(...args),
    subscribeToRequests: (...args: unknown[]) => subscribeToRequests(...args),
  };
});

vi.mock('../../lib/carts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/carts')>();
  return {
    ...actual,
    fetchRoomCarts: (...args: unknown[]) => fetchRoomCarts(...args),
    clearRoomCart: (...args: unknown[]) => clearRoomCart(...args),
    assignCart: (...args: unknown[]) => assignCart(...args),
    subscribeToCarts: (...args: unknown[]) => subscribeToCarts(...args),
  };
});

vi.mock('../../lib/catalogItems', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/catalogItems')>();
  return {
    ...actual,
    fetchCatalogItems: (...args: unknown[]) => fetchCatalogItems(...args),
  };
});

function emptySubscribe() {
  return { unsubscribe: vi.fn() };
}

beforeEach(() => {
  vi.clearAllMocks();
  subscribeToRequests.mockReturnValue(emptySubscribe());
  subscribeToCarts.mockReturnValue(emptySubscribe());
  fetchRoomRequests.mockResolvedValue({ status: 'ok', requests: [] });
  fetchRoomCarts.mockResolvedValue({ status: 'ok', carts: [] });
  fetchCatalogItems.mockResolvedValue({ status: 'ok', colourways: [] });
  setRequestStatus.mockResolvedValue({ status: 'saved', recordId: 'req-1' });
  clearRoomCart.mockResolvedValue({ status: 'saved', recordId: '2' });
  assignCart.mockResolvedValue({ status: 'saved', recordId: 'cart-new' });
});

describe('FR-03 (Almost complete) - scan items into room cart', () => {
  it.each([false, true])('assigns staged items safely when room 2 occupied is %s', async (occupied) => {
    if (occupied) {
      fetchRoomCarts.mockResolvedValue({ status: 'ok', carts: [makeCart({ fittingRoom: 2 })] });
      fetchRoomRequests.mockResolvedValue({ status: 'ok', requests: [makeRequest({ fittingRoom: 2 })] });
    }
    const user = userEvent.setup();
    fetchCatalogItems.mockResolvedValue({
      status: 'ok',
      colourways: [
        {
          key: 'nike-windrunner::black',
          styleId: 'nike-windrunner',
          title: 'Nike Windrunner Windbreaker',
          brand: 'Nike',
          apparelType: 'Jackets',
          designType: 'Windbreakers',
          colorId: 'black',
          colorLabel: 'Black',
          imagePath: 'items/nike-windbreaker.png',
          unitPrice: 120,
          sizes: [
            {
              variationId: 'nike-windrunner-black-m',
              styleId: 'nike-windrunner',
              title: 'Nike Windrunner Windbreaker',
              brand: 'Nike',
              apparelType: 'Jackets',
              designType: 'Windbreakers',
              colorId: 'black',
              colorLabel: 'Black',
              size: 'M',
              sizeOrder: 3,
              isDefault: true,
              imagePath: 'items/nike-windbreaker.png',
              unitPrice: 120,
              quantity: 4,
            },
          ],
        },
      ],
    });

    renderWithProviders(<AttendantScreen />, { route: '/attendant' });

    await user.click(await screen.findByRole('button', { name: /Check in items/i }));
    await screen.findByPlaceholderText(/Search title, brand, colour/i);

    const sizeGroup = await screen.findByRole('radiogroup', {
      name: /Sizes for Nike Windrunner Windbreaker/i,
    });
    await user.click(within(sizeGroup).getByRole('radio', { name: 'M' }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    if (occupied) {
      expect(screen.getByRole('button', { name: /Assign to room 1/i })).toBeEnabled();
      await user.click(screen.getByRole('radio', { name: /2 Occupied/i }));
      const replace = screen.getByRole('button', { name: 'Replace cart in room 2' });
      const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
      await user.click(replace);
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('1 open request'));
      expect(assignCart).not.toHaveBeenCalled();
      await user.click(replace);
      confirm.mockRestore();
    } else {
      await user.click(screen.getByRole('button', { name: /Assign to room 2/i }));
    }

    await waitFor(() => {
      expect(assignCart).toHaveBeenCalledWith(
        expect.objectContaining({
          fittingRoom: 2,
          variationIds: ['nike-windrunner-black-m'],
        }),
      );
    });
  });

  it.todo(
    'accepts real barcode-scanner input instead of the Check in items catalog picker',
  );
});

describe('FR-06 (Built) - manual end session and idle timeout', () => {
  it('clears a room cart and announces success', async () => {
    const user = userEvent.setup();
    const cart = makeCart({
      fittingRoom: 2,
      lastActivityAt: new Date().toISOString(),
    });
    fetchRoomCarts.mockResolvedValue({ status: 'ok', carts: [cart] });

    renderWithProviders(<AttendantScreen />, { route: '/attendant' });

    expect(
      await screen.findByRole('article', { name: /Room 2 cart/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/expires in/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear room' }));

    await waitFor(() => {
      expect(clearRoomCart).toHaveBeenCalledWith(cart.id);
    });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Cleared cart for fitting room 2.',
      );
    });
  });

  it('rolls back and announces when clear fails', async () => {
    const user = userEvent.setup();
    const cart = makeCart({ fittingRoom: 3 });
    fetchRoomCarts.mockResolvedValue({ status: 'ok', carts: [cart] });
    clearRoomCart.mockResolvedValue({
      status: 'error',
      message: 'network down',
    });

    renderWithProviders(<AttendantScreen />, { route: '/attendant' });
    await screen.findByRole('article', { name: /Room 3 cart/i });
    await user.click(screen.getByRole('button', { name: 'Clear room' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Could not clear room 3. Try again.',
      );
    });
    expect(
      screen.getByRole('article', { name: /Room 3 cart/i }),
    ).toBeInTheDocument();
  });
});

describe('FR-07 (Almost complete) - size request notifies attendant', () => {
  it('renders a pending size_swap request and lets the attendant deliver it', async () => {
    const user = userEvent.setup();
    const request = makeRequest({
      id: 'req-size',
      requestKind: 'size_swap',
      fittingRoom: 4,
      size: 'L',
      title: 'Nike Windrunner Windbreaker',
      status: 'pending',
    });
    fetchRoomRequests.mockResolvedValue({ status: 'ok', requests: [request] });

    renderWithProviders(<AttendantScreen />, { route: '/attendant' });

    expect(await screen.findByText('Size swap')).toBeInTheDocument();
    expect(
      screen.getByRole('listitem', {
        name: /Nike Windrunner Windbreaker, size L, fitting room 4/i,
      }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delivered' }));
    await waitFor(() => {
      expect(setRequestStatus).toHaveBeenCalledWith('req-size', 'fulfilled');
    });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /Delivered Nike Windrunner Windbreaker to fitting room 4/i,
      );
    });
  });

  it.todo(
    'shows an on-screen confirmation to the shopper once the attendant acknowledges the size request',
  );
});

describe('FR-09 (Almost complete) - live occupancy status', () => {
  it('marks occupied rooms and filters carts by selected room tab', async () => {
    const user = userEvent.setup();
    fetchRoomCarts.mockResolvedValue({
      status: 'ok',
      carts: [
        makeCart({ id: 'c2', fittingRoom: 2 }),
        makeCart({
          id: 'c4',
          fittingRoom: 4,
          items: [
            makeCartItem({
              id: 'i4',
              variationId: 'essential-zip-hoodie-black-m',
              title: 'Essential Full-Zip Hoodie',
            }),
          ],
        }),
      ],
    });

    renderWithProviders(<AttendantScreen />, { route: '/attendant' });

    const tablist = await screen.findByRole('tablist', {
      name: 'Fitting rooms',
    });
    expect(within(tablist).getAllByText('Occupied')).toHaveLength(2);

    const room4 = within(tablist)
      .getAllByRole('tab')
      .find((tab) => tab.querySelector('.attendant-room-tile-num')?.textContent === '4');
    expect(room4).toBeTruthy();
    await user.click(room4!);
    await waitFor(() => {
      expect(
        screen.queryByRole('article', { name: /Room 2 cart/i }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('article', { name: /Room 4 cart/i }),
      ).toBeInTheDocument();
    });
  });

  it('updates numbered room occupancy when carts change', async () => {
    renderWithProviders(<AttendantScreen />, { route: '/attendant' });
    const tabs = within(await screen.findByRole('tablist')).getAllByRole('tab').slice(1);
    tabs.forEach((tab, index) => expect(tab).toHaveAccessibleName(new RegExp(`^Room ${index + 1} Available`)));
    fetchRoomCarts.mockResolvedValue({ status: 'ok', carts: [makeCart({ fittingRoom: 1 })] });
    await act(async () => { subscribeToCarts.mock.calls[0][0].onChange(); });
    expect(tabs[0]).toHaveAccessibleName(/1 Occupied/);
  });

  it('shows oldest requests before carts and freezes handled wait times', async () => {
    const requests = [
      makeRequest({ id: 'new', title: 'New', createdAt: '2026-01-01T10:01:00Z' }),
      makeRequest({ id: 'old', title: 'Old', createdAt: '2026-01-01T10:00:00Z' }),
      makeRequest({ id: 'done', status: 'fulfilled', createdAt: '2026-01-01T10:00:00Z', fulfilledAt: '2026-01-01T10:05:00Z' }),
    ];
    fetchRoomRequests.mockResolvedValue({ status: 'ok', requests });
    renderWithProviders(<AttendantScreen />, { route: '/attendant' });
    const queue = await screen.findByRole('region', { name: 'Open fitting-room requests' });
    expect((await within(queue).findAllByRole('listitem'))[0]).toHaveTextContent('Old');
    const carts = screen.getByRole('region', { name: 'Room carts' });
    expect(queue.compareDocumentPosition(carts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Waited 5 min')).toBeVisible();
  });

  it('asks before clearing a visit with open requests', async () => {
    const user = userEvent.setup();
    const cart = makeCart({ fittingRoom: 2 });
    fetchRoomCarts.mockResolvedValue({ status: 'ok', carts: [cart] });
    fetchRoomRequests.mockResolvedValue({ status: 'ok', requests: [makeRequest({ fittingRoom: 2 })] });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderWithProviders(<AttendantScreen />, { route: '/attendant' });
    const clear = await screen.findByRole('button', { name: 'Clear room' });
    await user.click(clear);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('1 open request'));
    expect(clearRoomCart).not.toHaveBeenCalled();
    await user.click(clear);
    expect(clearRoomCart).toHaveBeenCalledWith(cart.id);
    confirm.mockRestore();
  });
});

describe('Current time in the fitting room', () => {
  const timer = () => screen.getByRole('timer', { name: 'Time in room' });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-29T12:07:59Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderVisit() {
    const cart = makeCart({
      createdAt: '2026-07-29T12:00:00Z',
      lastActivityAt: '2026-07-29T12:05:59Z',
    });
    fetchRoomCarts.mockResolvedValue({ status: 'ok', carts: [cart] });
    await act(async () => {
      renderWithProviders(<AttendantScreen />, { route: '/attendant' });
    });
    return cart;
  }

  it('ticks from check-in while activity resets only the inactivity countdown', async () => {
    const cart = await renderVisit();
    const card = screen.getByRole('article', { name: /Room 2 cart/i });
    expect(timer()).toHaveTextContent('In room 7m 59s');
    expect(card).toHaveTextContent(/expires in 8 min/i);
    expect(card).not.toHaveTextContent(/\b(avg|average|long|quick|on pace)\b/i);

    act(() => { vi.advanceTimersByTime(1_000); });
    expect(timer()).toHaveTextContent('In room 8m 00s');
    expect(fetchRoomCarts).toHaveBeenCalledTimes(1);

    fetchRoomCarts.mockResolvedValue({
      status: 'ok',
      carts: [{ ...cart, lastActivityAt: new Date().toISOString() }],
    });
    await act(async () => { subscribeToCarts.mock.calls[0][0].onChange(); });
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(timer()).toHaveTextContent('In room 8m 01s');
    expect(card).toHaveTextContent(/expires in 10 min/i);
  });

  it('starts the timer over when a different shopper checks into the same room', async () => {
    await renderVisit();
    expect(timer()).toHaveTextContent('In room 7m 59s');
    const now = new Date().toISOString();
    fetchRoomCarts.mockResolvedValue({
      status: 'ok',
      carts: [makeCart({ id: 'next-visit', createdAt: now, lastActivityAt: now })],
    });
    await act(async () => { subscribeToCarts.mock.calls[0][0].onChange(); });
    expect(timer()).toHaveTextContent('In room 0m 00s');
  });
});

describe('NFR-01 (Built) - anonymous session data', () => {
  it('does not render session tokens or PII in the attendant view', async () => {
    fetchRoomCarts.mockResolvedValue({
      status: 'ok',
      carts: [makeCart({ sessionToken: 'secret-session-token-xyz' })],
    });
    fetchRoomRequests.mockResolvedValue({
      status: 'ok',
      requests: [makeRequest()],
    });

    renderWithProviders(<AttendantScreen />, { route: '/attendant' });
    await screen.findByRole('heading', { name: 'Fitting Room Attendant' });
    expect(screen.queryByText(/secret-session-token-xyz/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/@|ssn|email/i);
  });
});

describe('NFR-04 (Built) - WCAG 2.1 AA interactive affordances', () => {
  it('exposes skip link, live region, and room tablist semantics', async () => {
    renderWithProviders(<AttendantScreen />, { route: '/attendant' });

    const skip = await screen.findByRole('link', {
      name: 'Skip to main content',
    });
    expect(skip).toHaveAttribute('href', '#main-content');
    expect(document.getElementById('main-content')).toBeTruthy();

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');

    const tablist = screen.getByRole('tablist', { name: 'Fitting rooms' });
    const allTab = within(tablist).getByRole('tab', { name: /All/i });
    expect(allTab).toHaveAttribute('aria-selected', 'true');
  });
});

describe('NFR-07 (Almost complete) - preserve data through brief interruptions', () => {
  it('lets slow queue reads finish and coalesces any missed events into one refresh', async () => {
    let resolveRead!: (value: unknown) => void;
    fetchRoomRequests.mockReturnValueOnce(new Promise(resolve => { resolveRead = resolve; }));
    renderWithProviders(<AttendantScreen />, { route: '/attendant' });
    const { onChange } = subscribeToRequests.mock.calls[0][0];
    const firstSignal = fetchRoomRequests.mock.calls[0][1];
    onChange();
    onChange();
    expect(firstSignal.aborted).toBe(false);
    expect(fetchRoomRequests).toHaveBeenCalledTimes(1);
    await act(async () => { resolveRead({ status: 'ok', requests: [] }); });
    expect(fetchRoomRequests).toHaveBeenCalledTimes(2);
    expect(screen.getByText('No open requests')).toBeInTheDocument();
  });

  it('does not declare rooms clear without a configured database', async () => {
    fetchRoomRequests.mockResolvedValue({ status: 'unavailable', reason: 'not_configured' });
    fetchRoomCarts.mockResolvedValue({ status: 'unavailable', reason: 'not_configured' });
    renderWithProviders(<AttendantScreen />, { route: '/attendant' });

    expect(screen.queryByText(/no open requests|no active carts/i)).not.toBeInTheDocument();
    expect(await screen.findByText(/Supabase is not configured/i)).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByText(/connecting|no open requests|no active carts/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /check in/i })).toBeDisabled();
  });

  it('shows Retry on request load errors and recovers', async () => {
    const user = userEvent.setup();
    fetchRoomRequests
      .mockResolvedValueOnce({ status: 'error', message: 'Could not load requests' })
      .mockResolvedValueOnce({
        status: 'ok',
        requests: [makeRequest({ id: 'recovered' })],
      });

    renderWithProviders(<AttendantScreen />, { route: '/attendant' });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Could not load requests/i,
    );
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('Size swap')).toBeInTheDocument();
    });
  });

  it('rolls a request card back when setRequestStatus fails', async () => {
    const user = userEvent.setup();
    fetchRoomRequests.mockResolvedValue({
      status: 'ok',
      requests: [makeRequest({ id: 'req-fail', status: 'pending' })],
    });
    setRequestStatus.mockResolvedValue({
      status: 'error',
      message: 'write failed',
    });

    renderWithProviders(<AttendantScreen />, { route: '/attendant' });
    await screen.findByRole('button', { name: 'Delivered' });
    await user.click(screen.getByRole('button', { name: 'Delivered' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /Could not update .* Try again/i,
      );
    });
    expect(screen.getByRole('button', { name: 'Delivered' })).toBeInTheDocument();
  });

  it.todo('queues failed writes for replay after reconnect (durable offline queue)');
});
