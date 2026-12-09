/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  type Handler,
  renderWithInstructorApi,
} from '../../../test/render-with-instructor-api';
import { Route } from './route';

const EarningsPage = Route.options.component!;

// The address stands in for the router's: a small store the page reads and
// writes through useSearch and useNavigate, with each write recorded.
type Search = { month?: string; from?: string; to?: string };
let search: Search = {};
const listeners = new Set<() => void>();
const navigations: Search[] = [];
const replaces: (boolean | undefined)[] = [];
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const validate = Route.options.validateSearch as (
  search: Record<string, unknown>,
) => Search;

// What a route's beforeLoad does with the address as typed: nothing when it is
// already what the validated values would write, else a replace redirect.
const correction = (raw: Record<string, unknown>) => {
  const beforeLoad = Route.options.beforeLoad as (ctx: {
    search: unknown;
    location: { search: Record<string, unknown> };
  }) => void;
  try {
    beforeLoad({ search: validate(raw), location: { search: raw } });
  } catch (thrown) {
    return thrown as { options: { replace?: boolean; search: unknown } };
  }
};
const correctedTo = (raw: Record<string, unknown>) => {
  const redirect = correction(raw);
  expect(redirect?.options.replace).toBe(true);
  return (
    redirect?.options.search as (prev: Record<string, unknown>) => unknown
  )(raw);
};

beforeEach(() => {
  search = {};
  navigations.length = 0;
  replaces.length = 0;
  vi.spyOn(Route, 'useSearch').mockImplementation(() =>
    useSyncExternalStore(subscribe, () => search),
  );
  vi.spyOn(Route, 'useNavigate').mockReturnValue(((opts: {
    search: Search;
    replace?: boolean;
  }) => {
    navigations.push(opts.search);
    replaces.push(opts.replace);
    search = validate(opts.search);
    for (const listener of listeners) listener();
  }) as never);
});

const totals = {
  orders: 3,
  grossMinor: 30000,
  discountMinor: 3000,
  refundMinor: 2000,
  feeMinor: 5000,
  netMinor: 20000,
};
const row = (courseId: string, courseTitle: string, over = {}) => ({
  courseId,
  courseTitle,
  orders: 2,
  grossMinor: 20000,
  discountMinor: 2000,
  refundMinor: 2000,
  feeMinor: 3000,
  netMinor: 13000,
  ...over,
});
const report = {
  currencies: [
    {
      currency: 'USD',
      courses: [
        row('c1', 'Intro to DynamoDB'),
        row('c2', 'Advanced Queries', {
          orders: 1,
          grossMinor: 10000,
          discountMinor: 1000,
          refundMinor: 0,
          feeMinor: 2000,
          netMinor: 7000,
        }),
      ],
      totals,
    },
  ],
};
const line = (n: number, over = {}) => ({
  entryId: `e${n}`,
  kind: 'sale',
  orderId: `order-${n}`,
  occurredAt: '2026-11-05T10:00:00.000Z',
  currency: 'USD',
  grossMinor: 10000,
  discountMinor: 1000,
  refundMinor: 0,
  feeMinor: 1500,
  netMinor: 7500,
  ...over,
});
const overview = {
  currencies: [
    {
      currency: 'USD',
      onHoldMinor: 5000,
      waitingMinor: 0,
      readyMinor: 7500,
      heldMinor: 0,
      nextReleaseAt: '2026-11-25T00:00:00.000Z',
    },
  ],
  payouts: [],
};

const open = (handlers: Record<string, Handler> = {}) =>
  renderWithInstructorApi(<EarningsPage />, {
    handlers: {
      'earnings.report': () => report,
      'earnings.lines': () => ({ lines: [] }),
      'payout.account': () => ({ status: 'active' }),
      'payout.overview': () => overview,
      ...handlers,
    },
  });

describe('earnings period in the address', () => {
  it('validates the month, or a range that wins over it', () => {
    expect(validate({})).toEqual({});
    expect(validate({ month: '2026-10' })).toEqual({ month: '2026-10' });
    expect(validate({ month: '2026-13' })).toEqual({});
    expect(validate({ month: 'soon' })).toEqual({});
    expect(
      validate({ month: '2026-10', from: '2026-10-05', to: '2026-10-09' }),
    ).toEqual({ from: '2026-10-05', to: '2026-10-09' });
    expect(validate({ from: '2026-10-05', to: '2026-10-05' })).toEqual({
      from: '2026-10-05',
      to: '2026-10-05',
    });
    // Both or neither, in order, and real days.
    expect(validate({ from: '2026-10-05' })).toEqual({});
    expect(validate({ from: '2026-10-09', to: '2026-10-05' })).toEqual({});
    expect(validate({ from: '2026-02-30', to: '2026-03-05' })).toEqual({});
    expect(
      validate({ month: '2026-10', from: '2026-10-09', to: '2026-10-05' }),
    ).toEqual({ month: '2026-10' });
  });

  it('replaces an invalid address with the value it fell back to', () => {
    expect(correction({})).toBeUndefined();
    expect(correction({ month: '2026-10' })).toBeUndefined();
    expect(correctedTo({ month: '2026-13' })).toEqual({
      month: undefined,
      from: undefined,
      to: undefined,
    });
    expect(
      correctedTo({ month: '2026-10', from: '2026-10-05', to: '2026-10-09' }),
    ).toMatchObject({ month: undefined, from: '2026-10-05' });
  });

  // The router gives a route `{ ...address, ...validated }`, so a key the
  // validated search leaves out would keep the value typed in the address.
  it('drops what it rejects from the search the router builds', () => {
    const routed = (raw: Record<string, unknown>) => ({
      ...raw,
      ...validate(raw),
    });
    expect(routed({ month: '2026-13' }).month).toBeUndefined();
    expect(
      routed({ month: '2026-08', from: '2026-07-01', to: '2026-07-10' }).month,
    ).toBeUndefined();
    expect(
      routed({ month: '2026-08', from: '2026-09-20', to: '2026-09-01' }),
    ).toMatchObject({ month: '2026-08', from: undefined, to: undefined });
    expect(routed({ from: '2026-02-30', to: '2026-03-05' })).toMatchObject({
      from: undefined,
      to: undefined,
    });

    const beforeLoad = Route.options.beforeLoad as (ctx: {
      search: unknown;
      location: { search: Record<string, unknown> };
    }) => void;
    for (const raw of [
      { month: '2026-13' },
      { month: '2026-08', from: '2026-07-01', to: '2026-07-10' },
      { from: '2026-09-20', to: '2026-09-01' },
    ]) {
      expect(() =>
        beforeLoad({ search: routed(raw), location: { search: raw } }),
      ).toThrow();
    }
  });

  it('asks for the month the address names', async () => {
    search = { month: '2026-02' };
    const { calls } = open();

    await screen.findByRole('table', { name: 'Earnings in USD' });
    expect(screen.getByLabelText('Month (UTC)')).toHaveValue('2026-02');
    expect(calls.find((c) => c.path === 'earnings.report')?.input).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
  });

  it('asks for the range the address names, in Custom range mode', async () => {
    search = { from: '2026-10-05', to: '2026-10-09' };
    const { calls } = open();

    await screen.findByRole('table', { name: 'Earnings in USD' });
    expect(screen.getByLabelText('From')).toHaveValue('2026-10-05');
    expect(screen.getByLabelText('To')).toHaveValue('2026-10-09');
    expect(calls.find((c) => c.path === 'earnings.report')?.input).toEqual({
      from: '2026-10-05',
      to: '2026-10-09',
    });
  });

  it('writes a chosen month to the address', async () => {
    open();

    await screen.findByRole('table', { name: 'Earnings in USD' });
    fireEvent.change(screen.getByLabelText('Month (UTC)'), {
      target: { value: '2026-02' },
    });

    expect(navigations.at(-1)).toEqual({ month: '2026-02' });
  });

  it('writes a custom range to the address, and a month again when chosen', async () => {
    const { user } = open();

    await screen.findByRole('table', { name: 'Earnings in USD' });
    await user.click(screen.getByRole('button', { name: 'Custom range' }));
    const to = screen.getByLabelText('To');
    await user.clear(to);
    const day = (screen.getByLabelText('From') as HTMLInputElement).value;
    await user.type(to, day);
    expect(navigations.at(-1)).toMatchObject({ from: day, to: day });
    expect(search.to).toBe(day);

    await user.click(screen.getByRole('button', { name: 'Choose a month' }));
    expect(navigations.at(-1)).toEqual({ month: undefined });
    expect(search).toEqual({});
    expect(await screen.findByLabelText('Month (UTC)')).toBeVisible();
  });
});

describe('earnings report', () => {
  it('sets the page title and keeps one h1', () => {
    open();
    expect(document.title).toBe('Earnings · Discava');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('shows a table per currency whose figures match the report', async () => {
    open();

    const table = await screen.findByRole('table', { name: 'Earnings in USD' });
    const first = within(table).getByText('Intro to DynamoDB').closest('tr')!;
    expect(
      within(first)
        .getAllByRole('cell')
        .map((cell) => cell.textContent?.replace('Show orders', '')),
    ).toEqual([
      'Intro to DynamoDB',
      '2',
      '$200.00',
      '$20.00',
      '$20.00',
      '$30.00',
      '$130.00',
    ]);
    const total = within(table).getByText('Total').closest('tr')!;
    expect(
      within(total)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual([
      'Total',
      '3',
      '$300.00',
      '$30.00',
      '$20.00',
      '$50.00',
      '$200.00',
    ]);
  });

  it('spaces its columns and keeps each amount on one line', async () => {
    open();

    const table = await screen.findByRole('table', { name: 'Earnings in USD' });
    for (const cell of [
      ...within(table).getAllByRole('columnheader'),
      ...within(table).getAllByRole('cell'),
    ]) {
      expect(cell).toHaveClass('px-2');
    }
    const first = within(table).getByText('Intro to DynamoDB').closest('tr')!;
    for (const amount of within(first).getAllByRole('cell').slice(1)) {
      expect(amount).toHaveClass('whitespace-nowrap');
    }
  });

  it('scrolls each table in a focusable region named by what it shows', async () => {
    const { user } = open({
      'payout.overview': () => ({
        currencies: [],
        payouts: [
          {
            payoutId: 'p1',
            currency: 'USD',
            amountMinor: 1000,
            status: 'sent',
            createdAt: '2026-11-10T00:00:00.000Z',
          },
        ],
      }),
      'earnings.lines': () => ({ lines: [line(1)] }),
    });

    const report = await screen.findByRole('region', {
      name: 'Earnings in USD',
    });
    expect(report).toHaveAttribute('tabindex', '0');
    expect(report).toHaveClass('overflow-x-auto');
    expect(
      within(report).getByRole('table', { name: 'Earnings in USD' }),
    ).toBeInTheDocument();

    await user.click(
      screen.getAllByRole('button', { name: 'Show orders' })[0]!,
    );
    const orders = await screen.findByRole('region', {
      name: 'Orders for Intro to DynamoDB',
    });
    expect(orders).toHaveAttribute('tabindex', '0');
    expect(orders).toHaveClass('overflow-x-auto');
    expect(
      within(orders).getByRole('table', { name: 'Orders' }),
    ).toBeInTheDocument();

    const payouts = await screen.findByRole('region', { name: 'Payouts' });
    expect(payouts).toHaveAttribute('tabindex', '0');
    expect(payouts).toHaveClass('overflow-x-auto');
    expect(
      within(payouts).getByRole('table', { name: 'Payouts' }),
    ).toBeInTheDocument();
  });

  it('breaks a long course title instead of widening the table', async () => {
    open({
      'earnings.report': () => ({
        currencies: [
          {
            currency: 'USD',
            courses: [row('c1', 'w'.repeat(70))],
            totals,
          },
        ],
      }),
    });

    const title = await screen.findByText('w'.repeat(70));
    const cell = title.closest('td');
    expect(cell).toHaveClass('[overflow-wrap:anywhere]');
    // `break-words` comes later in the stylesheet and would win, and
    // `overflow-wrap: break-word` doesn't narrow a table column.
    expect(cell).not.toHaveClass('break-words');
  });

  it('asks for the current UTC month by default', async () => {
    const { calls } = open();

    await screen.findByRole('table', { name: 'Earnings in USD' });
    const input = calls.find(({ path }) => path === 'earnings.report')!
      .input as { from: string; to: string };
    expect(input.from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(input.to.slice(0, 7)).toBe(input.from.slice(0, 7));
  });

  it('shows the empty state when there are no sales', async () => {
    open({ 'earnings.report': () => ({ currencies: [] }) });

    expect(
      await screen.findByText('No sales in this period'),
    ).toBeInTheDocument();
  });

  it("loads a course's orders, then more of them", async () => {
    const lines = vi.fn((input: unknown) =>
      (input as { cursor?: string }).cursor
        ? { lines: [line(3, { kind: 'refund', refundMinor: 500 })] }
        : { lines: [line(1), line(2)], nextCursor: 'next' },
    );
    const { user } = open({ 'earnings.lines': lines });

    await screen.findByRole('table', { name: 'Earnings in USD' });
    await user.click(
      screen.getAllByRole('button', { name: 'Show orders' })[0]!,
    );

    const orders = await screen.findByRole('table', { name: 'Orders' });
    expect(within(orders).getByText('order-1')).toBeInTheDocument();
    expect(within(orders).getByText('order-2')).toBeInTheDocument();
    expect(within(orders).getAllByText('Sale')).toHaveLength(2);
    expect(lines).toHaveBeenCalledWith(
      expect.objectContaining({ courseId: 'c1' }),
    );

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await within(orders).findByText('order-3')).toBeInTheDocument();
    expect(
      within(within(orders).getByText('order-3').closest('tr')!).getByText(
        'Refund',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('retries a failed "Load more" without losing the orders already shown', async () => {
    let failNext = true;
    const lines = vi.fn((input: unknown) => {
      if (!(input as { cursor?: string }).cursor) {
        return { lines: [line(1)], nextCursor: 'next' };
      }
      if (failNext) {
        failNext = false;
        throw new ApiError('INTERNAL_SERVER_ERROR', 'Down');
      }
      return { lines: [line(2)] };
    });
    const { user } = open({ 'earnings.lines': lines });

    await screen.findByRole('table', { name: 'Earnings in USD' });
    await user.click(
      screen.getAllByRole('button', { name: 'Show orders' })[0]!,
    );
    const orders = await screen.findByRole('table', { name: 'Orders' });
    await user.click(screen.getByRole('button', { name: 'Load more' }));

    expect(
      await screen.findByText("Couldn't load more orders"),
    ).toBeInTheDocument();
    expect(within(orders).getByText('order-1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await within(orders).findByText('order-2')).toBeInTheDocument();
  });

  it('offers Try again when the orders fail to load', async () => {
    let attempts = 0;
    const { user } = open({
      'earnings.lines': () => {
        attempts += 1;
        if (attempts === 1) {
          throw new ApiError('INTERNAL_SERVER_ERROR', 'Down');
        }
        return { lines: [line(1)] };
      },
    });

    await screen.findByRole('table', { name: 'Earnings in USD' });
    await user.click(
      screen.getAllByRole('button', { name: 'Show orders' })[0]!,
    );
    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('order-1')).toBeInTheDocument();
  });

  it('shows a reversed range on the To field, without asking the API', async () => {
    const { calls } = open();

    await screen.findByRole('table', { name: 'Earnings in USD' });
    fireEvent.click(screen.getByRole('button', { name: 'Custom range' }));
    const requests = () =>
      calls.filter(({ path }) => path === 'earnings.report').length;
    const before = requests();
    const to = screen.getByLabelText('To');
    navigations.length = 0;
    fireEvent.change(to, { target: { value: '2020-01-01' } });

    expect(
      await screen.findByText('End date must be on or after the start date'),
    ).toBeInTheDocument();
    expect(to).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(requests()).toBe(before);
    expect(navigations).toEqual([]);
  });

  it('adds one history entry for a date typed a digit at a time', async () => {
    search = { from: '2026-12-01', to: '2026-12-31' };
    const { calls } = open();

    await screen.findByRole('table', { name: 'Earnings in USD' });
    navigations.length = 0;
    replaces.length = 0;
    const requested = () =>
      calls
        .filter(({ path }) => path === 'earnings.report')
        .map(({ input }) => (input as { from: string }).from);
    const from = screen.getByLabelText('From');
    for (const typed of [
      '0002-12-01',
      '0020-12-01',
      '0202-12-01',
      '2026-12-02',
      '2026-12-03',
    ]) {
      fireEvent.change(from, { target: { value: typed } });
    }

    // Once the year is whole the range is the user's choice: one entry, and
    // a later change to the same field replaces it.
    expect(navigations.map((n) => n.from)).toEqual([
      '2026-12-02',
      '2026-12-03',
    ]);
    expect(replaces).toEqual([false, true]);
    expect(requested().filter((day) => day.startsWith('0'))).toEqual([]);
  });

  it('keeps the other sections when one fails', async () => {
    open({
      'earnings.report': () => {
        throw new ApiError('INTERNAL_SERVER_ERROR', 'The report is down');
      },
    });

    expect(
      await screen.findByText(
        'Something went wrong on our side. Try again in a moment.',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('Status:')).toBeInTheDocument();
    expect(
      await screen.findByText('Next release 25 Nov 2026'),
    ).toBeInTheDocument();
  });
});

describe('payout account', () => {
  const assign = vi.fn();
  beforeEach(() => {
    vi.stubGlobal('location', { ...window.location, assign });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    assign.mockReset();
  });

  it.each([
    ['not_started', 'Not set up', 'Set up payouts'],
    ['in_progress', 'In progress', 'Continue setup'],
    ['active', 'Active', 'Open Stripe dashboard'],
    ['restricted', 'Restricted', 'Fix account'],
  ])('shows %s with one action', async (status, label, action) => {
    open({ 'payout.account': () => ({ status }) });

    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: action })).toBeInTheDocument();
    const actions = [
      'Set up payouts',
      'Continue setup',
      'Open Stripe dashboard',
      'Fix account',
    ];
    expect(
      screen
        .getAllByRole('button')
        .filter((button) => actions.includes(button.textContent ?? '')),
    ).toHaveLength(1);
  });

  it('offers no action when payouts are unavailable', async () => {
    open({ 'payout.account': () => ({ status: 'unavailable' }) });

    expect(
      await screen.findByText("Payouts aren't available yet"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /set up|continue|fix|dashboard/i }),
    ).toBeNull();
  });

  it('starts onboarding with a return path and redirects', async () => {
    const startOnboarding = vi.fn(() => ({
      url: 'https://stripe.test/onboard',
    }));
    const { user } = open({
      'payout.account': () => ({ status: 'not_started' }),
      'payout.startOnboarding': startOnboarding,
    });

    await user.click(
      await screen.findByRole('button', { name: 'Set up payouts' }),
    );

    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://stripe.test/onboard'),
    );
    expect(startOnboarding).toHaveBeenCalledWith({ returnPath: '/earnings' });
  });

  it('opens the Stripe dashboard', async () => {
    const { user } = open({
      'payout.dashboardLink': () => ({ url: 'https://stripe.test/dash' }),
    });

    await user.click(
      await screen.findByRole('button', { name: 'Open Stripe dashboard' }),
    );

    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://stripe.test/dash'),
    );
  });

  it('shows why onboarding could not start', async () => {
    const { user } = open({
      'payout.account': () => ({ status: 'not_started' }),
      'payout.startOnboarding': () => {
        throw new ApiError(
          'PRECONDITION_FAILED',
          "This platform can't set up payout accounts yet",
        );
      },
    });

    await user.click(
      await screen.findByRole('button', { name: 'Set up payouts' }),
    );

    expect(
      await screen.findByText("This platform can't set up payout accounts yet"),
    ).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it('notes a stored status when Stripe is unavailable', async () => {
    open({ 'payout.account': () => ({ status: 'active', stale: true }) });

    expect(await screen.findByText('Active')).toBeInTheDocument();
    expect(screen.getByText(/Stripe can't be reached/)).toBeInTheDocument();
  });
});

describe('balance and payouts', () => {
  it('shows each bucket and the next release date', async () => {
    open({
      'payout.overview': () => ({
        currencies: [
          {
            currency: 'USD',
            onHoldMinor: 5000,
            waitingMinor: 1200,
            readyMinor: 7500,
            heldMinor: 0,
            nextReleaseAt: '2026-11-25T00:00:00.000Z',
          },
        ],
        payouts: [],
      }),
    });

    const hold = (await screen.findByText('On hold')).nextSibling!;
    expect(hold).toHaveTextContent('$50.00');
    expect(hold).toHaveTextContent('Next release 25 Nov 2026');
    expect(
      screen.getByText('Waiting for account setup').nextSibling,
    ).toHaveTextContent('$12.00');
    expect(screen.getByText('Ready').nextSibling).toHaveTextContent('$75.00');
    expect(screen.queryByText(/Held:/)).toBeNull();
    expect(screen.getByText('No payouts yet.')).toBeInTheDocument();
  });

  it('explains a negative balance as a deduction', async () => {
    open({
      'payout.overview': () => ({
        currencies: [
          {
            currency: 'USD',
            onHoldMinor: 0,
            waitingMinor: 0,
            readyMinor: -2500,
            heldMinor: 0,
          },
        ],
        payouts: [],
      }),
    });

    expect((await screen.findByText('Ready')).nextSibling).toHaveTextContent(
      '-$25.00',
    );
    expect(
      screen.getByText(/deducted from your next payout/),
    ).toBeInTheDocument();
  });

  it('shows held earnings with their explanation only when there are some', async () => {
    open({
      'payout.overview': () => ({
        currencies: [
          {
            currency: 'USD',
            onHoldMinor: 0,
            waitingMinor: 0,
            readyMinor: 0,
            heldMinor: 4000,
          },
        ],
        payouts: [],
      }),
    });

    expect(
      await screen.findByText('$40.00', { selector: 'span' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Earned before the platform changed its payment account. Contact the platform to be paid.',
      ),
    ).toBeInTheDocument();
  });

  it('lists payouts as Pending, Sent and Failed with the reason', async () => {
    const payout = (payoutId: string, status: string, over = {}) => ({
      payoutId,
      currency: 'USD',
      amountMinor: 1000,
      status,
      createdAt: '2026-11-10T00:00:00.000Z',
      ...over,
    });
    open({
      'payout.overview': () => ({
        currencies: [],
        payouts: [
          payout('p1', 'pending'),
          payout('p2', 'sent'),
          payout('p3', 'failed', { failureReason: 'Account closed' }),
        ],
      }),
    });

    const table = await screen.findByRole('table', { name: 'Payouts' });
    const statuses = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((tr) => within(tr).getAllByRole('cell')[2]!.textContent);
    expect(statuses).toEqual(['Pending', 'Sent', 'Failed: Account closed']);
  });

  it('shows an error for the balance while the report stays', async () => {
    open({
      'payout.overview': () => {
        throw new ApiError('INTERNAL_SERVER_ERROR', 'Balances are down');
      },
    });

    expect(
      await screen.findAllByText(
        'Something went wrong on our side. Try again in a moment.',
      ),
    ).not.toHaveLength(0);
    expect(
      await screen.findByRole('table', { name: 'Earnings in USD' }),
    ).toBeInTheDocument();
  });
});
