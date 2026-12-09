/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { LoadingState } from '@discava/common-shadcn/components/loading-state';
import {
  StatusMessage,
  useStatusMessage,
} from '@discava/common-shadcn/components/status-message';
import { Button } from '@discava/common-shadcn/components/ui/button';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useInstructorApi } from '../../../../../../api';
import { CouponRow } from './coupon-row';
import { CreateCouponDialog } from './create-coupon-dialog';

/**
 * A course's discount codes. A free course has nothing to discount, so it
 * shows a message and no way to create a code.
 */
export function CouponsScreen({ courseId }: { courseId: string }) {
  const trpc = useInstructorApi();
  const courseQuery = useQuery(trpc.course.view.queryOptions({ courseId }));
  const couponsQuery = useQuery(trpc.coupon.list.queryOptions({ courseId }));
  const [creating, setCreating] = useState(false);
  const [status, setStatus] = useStatusMessage();
  // The button that adds a code is replaced when the list gains its first
  // code or loses its last, so focus is sent to whichever one is on screen.
  const createRef = useRef<HTMLButtonElement>(null);
  // 'emptied': the last code was deleted and the list has redrawn.
  // 'filled': a first code was made, so wait for the list to show it.
  const [focusCreate, setFocusCreate] = useState<'emptied' | 'filled'>();
  const itemCount = couponsQuery.data?.items.length;
  useEffect(() => {
    if (
      (focusCreate === 'emptied' && itemCount !== undefined) ||
      (focusCreate === 'filled' && itemCount)
    ) {
      createRef.current?.focus();
      setFocusCreate(undefined);
    }
  }, [focusCreate, itemCount]);

  const failed = courseQuery.isError || couponsQuery.isError;
  if (failed) {
    return (
      <ErrorAlert
        type="error"
        header="Couldn't load the codes"
        onRetry={() => {
          if (courseQuery.isError) {
            void courseQuery.refetch();
          }
          if (couponsQuery.isError) {
            void couponsQuery.refetch();
          }
        }}
      >
        {apiErrorMessage(
          couponsQuery.isError ? couponsQuery.error : courseQuery.error,
        )}
      </ErrorAlert>
    );
  }
  if (courseQuery.isPending || couponsQuery.isPending) {
    return <LoadingState label="Loading codes…" />;
  }

  const { priceAmount, priceCurrency } = courseQuery.data;
  const items = couponsQuery.data.items;
  const free = priceAmount <= 0;

  return (
    <div className="space-y-4">
      <StatusMessage {...status} />
      {free && items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Set a price on this course to create codes
        </p>
      ) : (
        <>
          {!free && items.length > 0 && (
            <div>
              <Button
                ref={createRef}
                type="button"
                onClick={() => setCreating(true)}
              >
                Create code
              </Button>
            </div>
          )}
          {items.length === 0 ? (
            <div className="space-y-3 rounded-xl border p-6">
              <p className="text-sm text-muted-foreground">No codes yet</p>
              <Button
                ref={createRef}
                type="button"
                onClick={() => setCreating(true)}
              >
                Create code
              </Button>
            </div>
          ) : (
            <ul aria-label="Codes" className="divide-y rounded-xl border">
              {items.map((coupon) => (
                <CouponRow
                  key={coupon.code}
                  courseId={courseId}
                  coupon={coupon}
                  onChanged={setStatus}
                  onListEmptied={() => setFocusCreate('emptied')}
                />
              ))}
            </ul>
          )}
          {free && (
            <p className="text-sm text-muted-foreground">
              Set a price on this course to create codes
            </p>
          )}
        </>
      )}
      {!free && (
        <CreateCouponDialog
          courseId={courseId}
          currency={priceCurrency}
          priceAmount={priceAmount}
          open={creating}
          onOpenChange={setCreating}
          onCreated={(code) => {
            setStatus(`Created ${code}`);
            if (items.length === 0) {
              setFocusCreate('filled');
            }
          }}
        />
      )}
    </div>
  );
}
