/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PeriodPicker } from './period-picker';

// A date input fires `change` as the keyboard builds the year, so a typed
// date arrives as 0002-…, 0020-…, 0202-… and then 2026-….
const fireDate = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });

const custom = (over: Partial<Parameters<typeof PeriodPicker>[0]> = {}) => {
  const onPeriodChange = vi.fn();
  const onMonthChange = vi.fn();
  render(
    <PeriodPicker
      month="2026-12"
      range={{ from: '2026-12-01', to: '2026-12-31' }}
      onMonthChange={onMonthChange}
      onPeriodChange={onPeriodChange}
      {...over}
    />,
  );
  return { onPeriodChange, onMonthChange, user: userEvent.setup() };
};

describe('PeriodPicker custom range', () => {
  it('reports a typed date once, not for each half-typed year', async () => {
    const { onPeriodChange } = custom();

    const from = screen.getByLabelText('From');
    for (const typed of [
      '0002-02-01',
      '0020-02-01',
      '0202-02-01',
      '2026-02-01',
    ]) {
      fireDate(from, typed);
    }

    expect(onPeriodChange).toHaveBeenCalledTimes(1);
    expect(onPeriodChange).toHaveBeenCalledWith(
      { from: '2026-02-01', to: '2026-12-31' },
      expect.anything(),
    );
  });

  it('replaces the entry while the same field is still being edited', async () => {
    const { onPeriodChange, user } = custom();

    const from = screen.getByLabelText('From');
    fireDate(from, '2026-02-01');
    fireDate(from, '2026-02-02');
    await user.tab();
    fireDate(screen.getByLabelText('To'), '2026-12-30');

    expect(onPeriodChange.mock.calls.map((call) => call[1])).toEqual([
      { replace: false },
      { replace: true },
      { replace: false },
    ]);
  });

  it('shows a To before From on the To field without reporting it', async () => {
    const { onPeriodChange } = custom();

    const to = screen.getByLabelText('To');
    fireDate(to, '2026-11-01');

    expect(onPeriodChange).not.toHaveBeenCalled();
    expect(to).toHaveAttribute('aria-invalid', 'true');
    const message = 'End date must be on or after the start date';
    expect(screen.getByText(message)).toHaveAttribute(
      'id',
      to.getAttribute('aria-describedby'),
    );
  });

  it('shows a range over 366 days on the To field without reporting it', async () => {
    const { onPeriodChange } = custom();

    const to = screen.getByLabelText('To');
    fireDate(to, '2028-12-31');

    expect(onPeriodChange).not.toHaveBeenCalled();
    expect(to).toHaveAttribute('aria-invalid', 'true');
    expect(
      screen.getByText('Choose a period of at most 366 days'),
    ).toBeInTheDocument();
  });

  it('clears the error once the range is right', async () => {
    const { onPeriodChange } = custom();

    const to = screen.getByLabelText('To');
    fireDate(to, '2026-11-01');
    fireDate(to, '2026-12-15');

    expect(to).not.toHaveAttribute('aria-invalid', 'true');
    expect(onPeriodChange).toHaveBeenCalledTimes(1);
  });
});
