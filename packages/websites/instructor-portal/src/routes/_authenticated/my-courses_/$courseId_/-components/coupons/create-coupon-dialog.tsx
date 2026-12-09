/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { StatusMessage } from '@discava/common-shadcn/components/status-message';
import { Button } from '@discava/common-shadcn/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@discava/common-shadcn/components/ui/dialog';
import { Input } from '@discava/common-shadcn/components/ui/input';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { useDiscardGuard } from '@discava/common-shadcn/hooks/use-discard-guard';
import { useReturnFocus } from '@discava/common-shadcn/hooks/use-return-focus';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { formatPrice, parsePriceInput } from '@discava/common-web-utils/price';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useInstructorApi } from '../../../../../../api';
import { todayUtc } from './coupon-format';

const SELECT_CLASS =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs disabled:opacity-50';

const CODE_PATTERN = /^[A-Za-z0-9-]{4,24}$/;
const CODE_FORMAT_PROBLEM = 'Use 4 to 24 letters, digits or dashes';

const errorCode = (error: unknown) =>
  (error as { data?: { code?: string } } | null)?.data?.code;

/** The server's refusal of an amount above the course's price. */
const isAbovePrice = (error: unknown) => {
  const message = apiErrorMessage(error);
  return (
    errorCode(error) === 'BAD_REQUEST' &&
    message.startsWith('value ') &&
    message.includes('price')
  );
};

/** The field a refusal is about, and what to say there, or `null`. */
const fieldRefusal = (
  error: unknown,
  priceLimitProblem: string,
): { field: 'code' | 'value'; message: string } | null => {
  const message = apiErrorMessage(error);
  if (errorCode(error) === 'CONFLICT') {
    return { field: 'code', message };
  }
  if (errorCode(error) !== 'BAD_REQUEST') {
    return null;
  }
  if (message.startsWith('code ')) {
    return { field: 'code', message: CODE_FORMAT_PROBLEM };
  }
  if (message.startsWith('value ')) {
    return {
      field: 'value',
      message: isAbovePrice(error)
        ? priceLimitProblem
        : `${message.charAt(0).toUpperCase()}${message.slice(1)}`,
    };
  }
  return null;
};

/**
 * Makes a code. The code is optional: left empty, the server draws one. A
 * refusal that names the code or the amount shows on that field; any other
 * refusal shows in the dialog.
 */
export function CreateCouponDialog({
  courseId,
  currency,
  priceAmount,
  open,
  onOpenChange,
  onCreated,
}: {
  courseId: string;
  currency: string;
  priceAmount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (code: string) => void;
}) {
  const trpc = useInstructorApi();
  const queryClient = useQueryClient();
  const create = useMutation(trpc.coupon.create.mutationOptions());
  const [code, setCode] = useState('');
  const [type, setType] = useState<'percent' | 'fixed'>('percent');
  const [value, setValue] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [limit, setLimit] = useState('');
  const [valueProblem, setValueProblem] = useState<string | null>(null);
  const [limitProblem, setLimitProblem] = useState<string | null>(null);
  const [codeProblem, setCodeProblem] = useState<string | null>(null);
  const [codeNotice, setCodeNotice] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const valueRef = useRef<HTMLInputElement>(null);
  const limitRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setCode('');
    setType('percent');
    setValue('');
    setExpiresOn('');
    setLimit('');
    setValueProblem(null);
    setLimitProblem(null);
    setCodeProblem(null);
    create.reset();
  };

  const dirty =
    code !== '' ||
    type !== 'percent' ||
    value !== '' ||
    expiresOn !== '' ||
    limit !== '';
  const discard = () => {
    reset();
    onOpenChange(false);
  };
  const { contentProps, requestClose, confirmation } = useDiscardGuard({
    dirty,
    discard,
  });
  // The dialog has no trigger of its own, so it hands focus back itself.
  const { onCloseAutoFocus } = useReturnFocus(open);

  const priceLimitProblem = `Enter an amount no higher than the course price, ${formatPrice(priceAmount, currency)}`;

  const submit = async () => {
    if (create.isPending) {
      return;
    }
    setValueProblem(null);
    setLimitProblem(null);
    setCodeProblem(null);
    if (code.trim() !== '' && !CODE_PATTERN.test(code.trim())) {
      setCodeProblem(CODE_FORMAT_PROBLEM);
      codeRef.current?.focus();
      return;
    }
    let amount: number | undefined;
    if (type === 'percent') {
      const percent = /^\d+$/.test(value.trim())
        ? Number(value.trim())
        : Number.NaN;
      amount = percent >= 1 && percent <= 100 ? percent : undefined;
      if (amount === undefined) {
        setValueProblem('Enter a whole percentage from 1 to 100');
        valueRef.current?.focus();
        return;
      }
    } else {
      amount = parsePriceInput(value);
      if (amount === undefined || amount < 1) {
        setValueProblem(
          'Enter an amount with at most two decimals, at least 1.00',
        );
        valueRef.current?.focus();
        return;
      }
      if (amount > priceAmount) {
        setValueProblem(priceLimitProblem);
        valueRef.current?.focus();
        return;
      }
    }
    let maxRedemptions: number | undefined;
    if (limit.trim() !== '') {
      maxRedemptions = /^\d+$/.test(limit.trim())
        ? Number(limit.trim())
        : Number.NaN;
      if (!(maxRedemptions >= 1)) {
        setLimitProblem(
          'The maximum redemptions must be a whole number, at least 1',
        );
        limitRef.current?.focus();
        return;
      }
    }
    try {
      const created = await create.mutateAsync({
        courseId,
        ...(code.trim() !== '' && { code: code.trim() }),
        type,
        value: amount,
        ...(expiresOn !== '' && { expiresOn }),
        ...(maxRedemptions !== undefined && { maxRedemptions }),
      });
      onCreated(created.code);
    } catch (error) {
      // A refusal that names a field shows on it; the rest show in the dialog.
      const refused = fieldRefusal(error, priceLimitProblem);
      if (refused?.field === 'code') {
        codeRef.current?.focus();
      } else if (refused?.field === 'value') {
        valueRef.current?.focus();
      }
      // The price changed since the screen loaded: reload it, so the
      // message and the next check use the price the server holds.
      if (isAbovePrice(error)) {
        void queryClient.invalidateQueries(
          trpc.course.view.queryFilter({ courseId }),
        );
      }
      return;
    }
    reset();
    onOpenChange(false);
    void queryClient.invalidateQueries(trpc.coupon.list.pathFilter());
  };

  const refused = create.isError
    ? fieldRefusal(create.error, priceLimitProblem)
    : null;
  const codeShown =
    codeProblem ?? (refused?.field === 'code' ? refused.message : null);
  const valueShown =
    valueProblem ?? (refused?.field === 'value' ? refused.message : null);
  const pending = create.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          onOpenChange(true);
        } else {
          requestClose();
        }
      }}
    >
      <DialogContent
        className="sm:max-w-lg"
        {...contentProps}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>Create code</DialogTitle>
            <DialogDescription>
              Students enter the code at checkout to pay less for this course.
            </DialogDescription>
          </DialogHeader>

          {create.isError && refused === null && (
            <ErrorAlert type="error" header="Couldn't create the code">
              {apiErrorMessage(create.error)}
            </ErrorAlert>
          )}

          <div className="space-y-2">
            <Label htmlFor="coupon-code">Code (optional)</Label>
            <div className="flex gap-2">
              <Input
                id="coupon-code"
                ref={codeRef}
                value={code}
                autoComplete="off"
                aria-invalid={codeShown !== null || undefined}
                aria-describedby="coupon-code-help"
                onChange={(event) => {
                  setCode(event.target.value);
                  setCodeNotice(null);
                  setCodeProblem(null);
                  create.reset();
                }}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setCode('');
                  setCodeNotice(
                    'The code field is empty: a code is generated when you create it.',
                  );
                  codeRef.current?.focus();
                }}
              >
                Generate
              </Button>
            </div>
            <StatusMessage message={codeNotice} visuallyHidden />
            <p
              id="coupon-code-help"
              className={
                codeShown !== null
                  ? 'text-sm text-destructive'
                  : 'text-xs text-muted-foreground'
              }
            >
              {codeShown ??
                'Leave empty to generate a code, or enter 4 to 24 letters, digits or dashes.'}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="coupon-type">Type</Label>
              <select
                id="coupon-type"
                className={SELECT_CLASS}
                value={type}
                onChange={(event) =>
                  setType(event.target.value as 'percent' | 'fixed')
                }
              >
                <option value="percent">Percent off</option>
                <option value="fixed">Fixed amount</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="coupon-value">
                {type === 'percent' ? 'Percent' : `Amount (${currency})`}
              </Label>
              <Input
                id="coupon-value"
                ref={valueRef}
                inputMode="decimal"
                value={value}
                autoComplete="off"
                aria-invalid={valueShown !== null || undefined}
                aria-describedby={
                  valueShown !== null ? 'coupon-value-error' : undefined
                }
                onChange={(event) => {
                  setValue(event.target.value);
                  setValueProblem(null);
                  create.reset();
                }}
              />
              {valueShown !== null && (
                <p id="coupon-value-error" className="text-sm text-destructive">
                  {valueShown}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="coupon-expires">Expires on (optional)</Label>
              <Input
                id="coupon-expires"
                type="date"
                min={todayUtc()}
                value={expiresOn}
                aria-describedby="coupon-expires-help"
                onChange={(event) => setExpiresOn(event.target.value)}
              />
              <p
                id="coupon-expires-help"
                className="text-xs text-muted-foreground"
              >
                Ends at the end of that day, UTC
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="coupon-limit">
                Maximum redemptions (optional)
              </Label>
              <Input
                id="coupon-limit"
                ref={limitRef}
                inputMode="numeric"
                value={limit}
                autoComplete="off"
                aria-invalid={limitProblem !== null || undefined}
                aria-describedby={
                  limitProblem !== null ? 'coupon-limit-error' : undefined
                }
                onChange={(event) => setLimit(event.target.value)}
              />
              {limitProblem !== null && (
                <p id="coupon-limit-error" className="text-sm text-destructive">
                  {limitProblem}
                </p>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={discard}>
              Cancel
            </Button>
            <PendingButton
              type="submit"
              pending={pending}
              pendingLabel="Creating…"
            >
              Create
            </PendingButton>
          </DialogFooter>
        </form>
        {confirmation}
      </DialogContent>
    </Dialog>
  );
}
