import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { fetchSizeOptions } from '../lib/fetchSizeOptions';
import { persistItemRequest } from '../lib/itemRequests';
import { makeCartItem } from '../test/fixtures';
import { renderWithProviders } from '../test/renderWithProviders';
import { CartItemSelection } from './CartItemSelection';

vi.mock('../lib/fetchSizeOptions');
vi.mock('../lib/itemRequests');

const item = makeCartItem();
const props = {
  requests: [],
  onRequested: vi.fn(),
  items: [item],
  sessionToken: 'first',
  fittingRoom: 4,
  onActivity: vi.fn(),
  onSelect: vi.fn(),
  onSkip: vi.fn(),
  onDone: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchSizeOptions).mockResolvedValue({
    status: 'ok',
    options: [
      { ...item, sizeOrder: 1, quantity: 1, isTriedOn: true },
      { ...item, sizeOrder: 2, variationId: 'large', size: 'L', quantity: 1, isTriedOn: false },
      { ...item, sizeOrder: 3, variationId: 'xl', size: 'XL', quantity: 0, isTriedOn: false },
    ],
  });
  vi.mocked(persistItemRequest).mockResolvedValue({ status: 'saved', recordId: 'first' });
});

it('requests a stocked alternative once without opening feedback and resets for a new visit', async () => {
  const user = userEvent.setup();
  const view = renderWithProviders(<CartItemSelection {...props} />);
  expect(fetchSizeOptions).not.toHaveBeenCalled();
  await user.click(screen.getByText('Another size'));
  expect(screen.getByText('Current size M')).toBeVisible();
  expect(screen.queryByText('Request M')).toBeNull();
  expect(await screen.findByText('XL unavailable')).toBeDisabled();
  await user.dblClick(screen.getByText('Request L'));
  expect(persistItemRequest).toHaveBeenCalledTimes(1);
  expect(persistItemRequest).toHaveBeenCalledWith({
    sessionToken: 'first',
    fittingRoom: 4,
    sourceSurveyItemId: item.variationId,
    variationId: 'large',
    size: 'L',
    requestKind: 'size_swap',
  });
  expect(props.onSelect).not.toHaveBeenCalled();
  expect(await screen.findByText('Requested L')).toBeDisabled();
  view.rerender(<CartItemSelection {...props} sessionToken="second" />);
  expect(screen.queryByText('Requested L')).toBeNull();
  await user.click(screen.getByText('Another size'));
  expect(await screen.findByText('Request L')).toBeEnabled();
});

it('allows retries after inventory and request failures on a rated item', async () => {
  const user = userEvent.setup();
  vi.mocked(fetchSizeOptions).mockResolvedValueOnce({ status: 'error', message: 'offline' });
  vi.mocked(persistItemRequest).mockResolvedValueOnce({ status: 'error', message: 'offline' });
  renderWithProviders(<CartItemSelection {...props} items={[{ ...item, status: 'rated' }]} />);
  await user.click(screen.getByText('Another size'));
  await user.click(await screen.findByText('Try again'));
  await user.click(await screen.findByText('Request L'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t request size L');
  await user.click(screen.getByText('Request L'));
  expect(await screen.findByText('Requested L')).toBeDisabled();
  expect(props.onRequested).toHaveBeenCalledWith(expect.objectContaining({ size: 'L' }));
  expect(screen.getByText('Rated')).toBeVisible();
});

it('checks before finishing if the previous requests could not be loaded', async () => {
  const user = userEvent.setup();
  renderWithProviders(<CartItemSelection {...props} unchecked />);
  await user.click(screen.getByRole('button', { name: "I'm done" }));
  expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t check your requests');
  expect(props.onDone).not.toHaveBeenCalled();
});

it.each([
  ['fulfilled', 'delivered'],
  ['cancelled', 'out of stock'],
] as const)(
  'reports a %s request and allows finishing without a pending warning',
  async (status, text) => {
    const user = userEvent.setup();
    renderWithProviders(
      <CartItemSelection
        {...props}
        requests={[
          {
            status,
            variationId: 'large',
            requestKind: 'size_swap',
            size: 'L',
            sourceSurveyItemId: item.variationId,
          },
        ]}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(text);
    await user.click(screen.getByRole('button', { name: "I'm done" }));
    expect(props.onDone).toHaveBeenCalledOnce();
  },
);
