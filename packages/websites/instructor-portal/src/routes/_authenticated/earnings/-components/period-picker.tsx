/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { Button } from '@discava/common-shadcn/components/ui/button';
import { Input } from '@discava/common-shadcn/components/ui/input';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { useEffect, useId, useRef, useState } from 'react';
import { monthPeriod, type Period } from './period';

// The API's limit on a report's length, in days (EARNINGS_MAX_DAYS there).
const MAX_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

// A date input fires `change` as the year is typed, so 0002, 0020 and 0202
// pass by on the way to 2026. Nothing before 1970 is worth asking about.
const isTypedDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  value >= '1970-01-01' &&
  new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

/** Why a range can't be reported on, or undefined when it can (or isn't done). */
const rangeError = ({ from, to }: Period): string | undefined => {
  if (!isTypedDay(from) || !isTypedDay(to)) return undefined;
  if (to < from) return 'End date must be on or after the start date';
  const days =
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS +
    1;
  if (days > MAX_DAYS) return `Choose a period of at most ${MAX_DAYS} days`;
  return undefined;
};

/**
 * The period to report on: a UTC month, or a custom range of days. A range is
 * passed on once both dates are whole and valid; while the user is still
 * editing the same field it replaces the history entry instead of adding one.
 */
export function PeriodPicker({
  month,
  range: addressRange,
  onMonthChange,
  onPeriodChange,
}: {
  month: string;
  /** The custom range the address holds, if it holds one. */
  range?: Period;
  onMonthChange: (month: string) => void;
  onPeriodChange: (period: Period, options: { replace: boolean }) => void;
}) {
  const [custom, setCustom] = useState(Boolean(addressRange));
  const [range, setRange] = useState<Period>(
    () => addressRange ?? monthPeriod(month),
  );

  // Back and Forward change the address; the fields follow it.
  const addressFrom = addressRange?.from;
  const addressTo = addressRange?.to;
  useEffect(() => {
    if (addressFrom && addressTo) {
      setRange({ from: addressFrom, to: addressTo });
      setCustom(true);
    } else {
      setCustom(false);
    }
  }, [addressFrom, addressTo]);

  const fromRef = useRef<HTMLInputElement>(null);
  const monthRef = useRef<HTMLInputElement>(null);
  const moved = useRef(false);

  // After either button swaps the fields, focus the first new one.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    (custom ? fromRef : monthRef).current?.focus();
  }, [custom]);

  // The field whose edits already made a history entry, until it loses focus.
  const committed = useRef<'from' | 'to' | undefined>(undefined);
  const errorId = useId();
  const error = rangeError(range);

  const changeRange = (field: 'from' | 'to', next: Period) => {
    setRange(next);
    if (!isTypedDay(next.from) || !isTypedDay(next.to) || rangeError(next)) {
      return;
    }
    onPeriodChange(next, { replace: committed.current === field });
    committed.current = field;
  };

  return (
    <div className="flex flex-wrap items-end gap-3">
      {custom ? (
        <>
          <div className="space-y-1">
            <Label htmlFor="earnings-from">From</Label>
            <Input
              ref={fromRef}
              id="earnings-from"
              type="date"
              value={range.from}
              onChange={(event) =>
                changeRange('from', { ...range, from: event.target.value })
              }
              onBlur={() => {
                committed.current = undefined;
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="earnings-to">To</Label>
            <Input
              id="earnings-to"
              type="date"
              value={range.to}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) =>
                changeRange('to', { ...range, to: event.target.value })
              }
              onBlur={() => {
                committed.current = undefined;
              }}
            />
            {error && (
              <p id={errorId} className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              moved.current = true;
              setCustom(false);
              onMonthChange(month);
            }}
          >
            Choose a month
          </Button>
        </>
      ) : (
        <>
          <div className="space-y-1">
            <Label htmlFor="earnings-month">Month (UTC)</Label>
            <Input
              ref={monthRef}
              id="earnings-month"
              type="month"
              value={month}
              onChange={(event) => {
                if (event.target.value) onMonthChange(event.target.value);
              }}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setRange(monthPeriod(month));
              moved.current = true;
              setCustom(true);
            }}
          >
            Custom range
          </Button>
        </>
      )}
    </div>
  );
}
