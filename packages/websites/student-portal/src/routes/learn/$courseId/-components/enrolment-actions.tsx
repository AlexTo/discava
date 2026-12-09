/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { Badge } from '@discava/common-shadcn/components/ui/badge';
import { Button } from '@discava/common-shadcn/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@discava/common-shadcn/components/ui/dialog';
import { Progress } from '@discava/common-shadcn/components/ui/progress';
import { useReturnFocus } from '@discava/common-shadcn/hooks/use-return-focus';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { formatPrice, refundTerms } from '@discava/common-web-utils/price';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { CircleCheck, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { useCoreApi } from '../../../../api';
import { removeCoursePlayerQueries } from '../../../../hooks/use-course-player';
import { type AppliedCoupon, CouponField } from './coupon-field';
import { useCheckoutReturn } from './use-checkout-return';

const REFUND_POLL_INTERVAL_MS = 2_000;
// How long a pending refund is polled before the page says it is still being
// processed.
const REFUND_POLL_LIMIT_MS = 120_000;

const errorCode = (error: unknown) =>
  (error as { data?: { code?: string } } | null)?.data?.code;

// Why enrolling failed, in the student's terms. core-api refuses a course
// that's no longer published (a draft or archived course) with NOT_FOUND.
const enrolErrorMessage = (error: unknown) =>
  errorCode(error) === 'NOT_FOUND'
    ? 'This course is no longer open for enrolment.'
    : errorCode(error) === 'PRECONDITION_FAILED'
      ? 'This course must be purchased'
      : apiErrorMessage(error);

const PAYMENTS_UNAVAILABLE =
  'Payments are unavailable right now. Please try again later.';

// payment.checkout refuses with this while Stripe isn't connected.
const isPaymentsUnavailable = (error: unknown) =>
  errorCode(error) === 'PRECONDITION_FAILED' &&
  ((error as Error).message ?? '').startsWith('Payments are unavailable');

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

// The course page's call to action: sign in, enrol or buy, or continue
// learning, depending on who is looking. Enrolling calls core-api's
// course.enrol, which is idempotent, so a double click or a stale page can't
// enrol twice. A priced course is bought through payment.checkout, which
// sends the student to the hosted payment page; only the enrolment the
// payment creates (read from course.myEnrolment) unlocks the course.
export function EnrolmentActions({
  courseId,
  courseTitle,
  priceAmount = 0,
  priceCurrency = 'USD',
  refundWindowDays,
  refundProgressLimitPercent,
  continueTo,
  refundOnly = false,
}: {
  courseId: string;
  courseTitle: string;
  priceAmount?: number;
  priceCurrency?: string;
  // The refund terms shown beside the price, as course.publicView gives them;
  // the API decides the real ones.
  refundWindowDays?: number;
  refundProgressLimitPercent?: number;
  // Where a student who has just enrolled goes on: a lesson they were
  // looking at, such as a free preview. Without it they are sent to their
  // next lesson.
  continueTo?: { lessonId: string };
  // Only what a student who paid can still do about a refund, for a course
  // that is closed to enrolment (an archived one, whose landing page is gone).
  refundOnly?: boolean;
}) {
  const trpc = useCoreApi();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const [signInOpen, setSignInOpen] = useState(false);
  const [enrolledOpen, setEnrolledOpen] = useState(false);
  // Signing in from here comes back to this course, to finish enrolling.
  const here = useLocation().href;
  const navigate = useNavigate();
  // Enrolling, or returning from a confirmed payment, opens the learner's
  // next lesson. `replace` keeps ?checkout=success out of the history, so
  // Back can't bounce them into the lesson again.
  const startLearning = useCallback(
    (replace: boolean) =>
      void navigate({
        to: '/learn/$courseId/start',
        params: { courseId },
        ...(replace && { replace }),
      }),
    [navigate, courseId],
  );

  const enrolmentQuery = useQuery(
    trpc.course.myEnrolment.queryOptions(
      { courseId },
      { enabled: isAuthenticated },
    ),
  );
  const enrol = useMutation(
    trpc.course.enrol.mutationOptions({
      onSuccess: (enrolment) => {
        // enrol never reports whether the enrolment was bought: keep what was
        // known, and a new or restored enrolment is never paid for.
        queryClient.setQueryData(
          trpc.course.myEnrolment.queryKey({ courseId }),
          (current) => ({
            ...enrolment,
            paidFor: current?.paidFor ?? false,
            refundedBefore: current?.refundedBefore ?? false,
          }),
        );
        if (continueTo) {
          setEnrolledOpen(true);
        } else {
          startLearning(false);
        }
      },
    }),
  );

  const [leaveOpen, setLeaveOpen] = useState(false);
  // Leaving or asking for a refund removes the button that opened its dialog,
  // so the dialog hands focus to what replaced it: the notice that the
  // enrolment ended, or the refund's status line.
  const endedRef = useRef<HTMLDivElement>(null);
  const refundStatusRef = useRef<HTMLParagraphElement>(null);
  const focusAfterClose = useRef<'ended' | 'refund' | undefined>(undefined);
  // Enrolling from a free preview removes the "Enrol now" button that opened
  // the "You're enrolled" dialog, so closing it focuses the enrolled view's
  // first control.
  // Typed as the Button's element; with `asChild` it holds the link.
  const learnLinkRef = useRef<HTMLButtonElement>(null);
  const leaveReturn = useReturnFocus(leaveOpen);
  const unenrol = useMutation(
    trpc.course.unenrol.mutationOptions({
      onSuccess: (left) => {
        focusAfterClose.current = 'ended';
        setLeaveOpen(false);
        queryClient.setQueryData(
          trpc.course.myEnrolment.queryKey({ courseId }),
          left,
        );
      },
    }),
  );

  const enrolment = enrolmentQuery.data;
  // Once the enrolment has ended, by leaving or by a refund, the course's
  // player data is no longer the student's to see, so going back to the
  // course asks for it again instead of showing the cached copy.
  const dropped = enrolment?.status === 'dropped';
  useEffect(() => {
    if (dropped) removeCoursePlayerQueries(queryClient, trpc, courseId);
  }, [dropped, queryClient, trpc, courseId]);
  const enrolled =
    enrolment?.status === 'active' || enrolment?.status === 'completed';
  const onEnrolledAfterCheckout = useCallback(
    () => startLearning(true),
    [startLearning],
  );
  const checkoutReturn = useCheckoutReturn({
    courseId,
    enabled: isAuthenticated && !enrolmentQuery.isPending,
    enrolled,
    onEnrolled: onEnrolledAfterCheckout,
  });

  // The student's purchase: whether, and until when, it can be refunded. It
  // is read whatever the course costs now, since the instructor may have made
  // a course free that the student paid for.
  const pricedCourse = priceAmount > 0;
  const orderQuery = useQuery(
    trpc.payment.myOrder.queryOptions(
      { courseId },
      {
        enabled:
          isAuthenticated && (enrolled || enrolment?.status === 'dropped'),
      },
    ),
  );
  const order = orderQuery.data;
  const refundFailed =
    order?.status === 'paid' && order.refundFailedAt !== undefined;
  const refundPending =
    order?.status === 'paid' &&
    order.refundRequestedAt !== undefined &&
    !refundFailed;
  // Bumped by "Check again" to poll for another round.
  const [refundPollRound, setRefundPollRound] = useState(0);
  const [refundPollTimedOut, setRefundPollTimedOut] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const refundReturn = useReturnFocus(refundOpen);
  const afterClose =
    (returnFocus: (event: Event) => void) => (event: Event) => {
      const target =
        focusAfterClose.current === 'ended'
          ? endedRef.current
          : focusAfterClose.current === 'refund'
            ? refundStatusRef.current
            : null;
      focusAfterClose.current = undefined;
      if (target) {
        event.preventDefault();
        target.focus();
      } else {
        returnFocus(event);
      }
    };
  const requestRefund = useMutation(
    trpc.payment.requestRefund.mutationOptions({
      onSuccess: ({ refundRequestedAt }) => {
        focusAfterClose.current = 'refund';
        setRefundOpen(false);
        queryClient.setQueryData(
          trpc.payment.myOrder.queryKey({ courseId }),
          (current) =>
            current && {
              ...current,
              canRequestRefund: false,
              refundRequestedAt,
            },
        );
      },
    }),
  );
  // The refund ends the enrolment once Stripe confirms it, so while one is
  // pending the page asks again, as it does while confirming a payment, and
  // stops after REFUND_POLL_LIMIT_MS.
  useEffect(() => {
    if (!refundPending) return;
    setRefundPollTimedOut(false);
    const stop = setTimeout(() => {
      clearInterval(poll);
      setRefundPollTimedOut(true);
    }, REFUND_POLL_LIMIT_MS);
    const poll = setInterval(() => {
      void queryClient.invalidateQueries({
        queryKey: trpc.course.myEnrolment.queryKey({ courseId }),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.payment.myOrder.queryKey({ courseId }),
      });
    }, REFUND_POLL_INTERVAL_MS);
    return () => {
      clearInterval(poll);
      clearTimeout(stop);
    };
  }, [refundPending, refundPollRound, queryClient, trpc, courseId]);

  // A stale page can show a course as free after it got a price.
  const priced =
    priceAmount > 0 || errorCode(enrol.error) === 'PRECONDITION_FAILED';
  const availableQuery = useQuery(
    trpc.payment.available.queryOptions(undefined, {
      enabled: isAuthenticated && priced && !enrolled,
    }),
  );
  // The code the student applied, shown in the price summary and passed to
  // the checkout. The server validates and prices it again at checkout.
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  // Whether the last checkout attempt was a free enrolment, so a failure is
  // worded for enrolling, not paying. The refused code is dropped on failure.
  const [attemptWasFree, setAttemptWasFree] = useState(false);
  const checkout = useMutation(
    trpc.payment.checkout.mutationOptions({
      onSuccess: async (result) => {
        if ('checkoutUrl' in result) {
          window.location.assign(result.checkoutUrl);
          return;
        }
        // A code that made the course free enrolled the student: no payment.
        await queryClient.invalidateQueries({
          queryKey: trpc.course.myEnrolment.queryKey({ courseId }),
        });
        if (continueTo) {
          setEnrolledOpen(true);
        } else {
          startLearning(false);
        }
      },
      // A refusal of the code at this point (it expired since it was applied)
      // shows its message and goes back to the list price.
      onError: (error) => {
        if (
          errorCode(error) === 'PRECONDITION_FAILED' &&
          !isPaymentsUnavailable(error)
        ) {
          setCoupon(null);
        }
      },
    }),
  );
  // An error from an earlier code doesn't describe the newly applied one.
  const changeCoupon = (next: AppliedCoupon | null) => {
    if (checkout.isError) checkout.reset();
    setCoupon(next);
  };
  const paymentsUnavailable =
    availableQuery.data?.available === false ||
    isPaymentsUnavailable(checkout.error);
  const priceLine = (
    <>
      <p className="text-lg font-semibold">
        {formatPrice(priceAmount, priceCurrency)}
      </p>
      {pricedCourse &&
      refundWindowDays !== undefined &&
      refundProgressLimitPercent !== undefined ? (
        <p className="text-sm text-muted-foreground">
          {refundTerms(refundWindowDays, refundProgressLimitPercent)}
        </p>
      ) : null}
    </>
  );
  const refundedBeforeWarning =
    pricedCourse && enrolment?.refundedBefore ? (
      <p className="text-sm text-muted-foreground">
        You were refunded for this course before. If you buy it again, it can't
        be refunded.
      </p>
    ) : null;
  const buyButton = () =>
    paymentsUnavailable ? (
      <ErrorAlert type="info" header="Payments unavailable">
        {PAYMENTS_UNAVAILABLE}
      </ErrorAlert>
    ) : availableQuery.isPending ? (
      <Button className="w-full" size="lg" disabled>
        Checking payment…
      </Button>
    ) : (
      <>
        <CouponField
          courseId={courseId}
          applied={coupon}
          onApply={changeCoupon}
          onRemove={() => changeCoupon(null)}
        />
        {coupon?.isFree ? (
          <p className="text-sm text-muted-foreground">No payment is needed.</p>
        ) : null}
        <PendingButton
          className="w-full"
          size="lg"
          pending={checkout.isPending || checkout.isSuccess}
          pendingLabel={coupon?.isFree ? 'Enrolling…' : 'Starting payment…'}
          onClick={() => {
            setAttemptWasFree(coupon?.isFree === true);
            checkout.mutate({
              courseId,
              ...(coupon && { couponCode: coupon.code }),
            });
          }}
        >
          {coupon?.isFree
            ? 'Enrol for free'
            : coupon
              ? `Pay ${formatPrice(coupon.totalAmount, coupon.currency)}`
              : 'Buy now'}
        </PendingButton>
      </>
    );
  const buy = () => (
    <>
      {refundedBeforeWarning}
      {buyButton()}
    </>
  );
  const learnLink = (label: string) => (
    <Button ref={learnLinkRef} className="w-full" size="lg" asChild>
      <Link to="/learn/$courseId/home" params={{ courseId }}>
        {label}
      </Link>
    </Button>
  );

  // What a student who bought the course can do about a refund.
  const refundSection =
    order?.status !== 'paid' ? null : refundFailed ? (
      <ErrorAlert type="error" header="Your refund failed">
        The refund you requested on{' '}
        {formatDate(order.refundRequestedAt ?? order.paidAt)} could not be
        completed, and you have not been refunded. Your access continues. Please
        contact support to sort out your refund.
      </ErrorAlert>
    ) : order.refundRequestedAt ? (
      <>
        <p
          ref={refundStatusRef}
          role="status"
          tabIndex={-1}
          className="text-sm text-muted-foreground outline-none"
        >
          Refund requested on {formatDate(order.refundRequestedAt)}. Your access
          ends when it is confirmed.
        </p>
        {refundPollTimedOut ? (
          <>
            <ErrorAlert type="info" header="Still being processed">
              Your refund is still being processed. This can take a while.
            </ErrorAlert>
            <Button
              className="w-full"
              variant="outline"
              onClick={() => {
                // The button hides while the next round runs.
                refundStatusRef.current?.focus();
                setRefundPollRound((round) => round + 1);
              }}
            >
              Check again
            </Button>
          </>
        ) : null}
      </>
    ) : order.canRequestRefund ? (
      <>
        <p className="text-sm text-muted-foreground">
          You can request a refund until {formatDate(order.refundableUntil)}.
        </p>
        <Button
          className="w-full"
          variant="outline"
          onClick={() => setRefundOpen(true)}
        >
          Request a refund
        </Button>
      </>
    ) : order.refundBlockedBy === 'window-ended' ? (
      <p className="text-sm text-muted-foreground">
        The refund period for this course ended on{' '}
        {formatDate(order.refundableUntil)}.
      </p>
    ) : order.refundBlockedBy === 'completed' ? (
      <p className="text-sm text-muted-foreground">
        A course can't be refunded after you have completed it.
      </p>
    ) : order.refundBlockedBy === 'progress-limit' ? (
      <p className="text-sm text-muted-foreground">
        Refunds end once you've completed half of the course.
      </p>
    ) : order.refundBlockedBy === 'refunded-before' ? (
      <p className="text-sm text-muted-foreground">
        You were refunded for this course before, so this purchase can't be
        refunded.
      </p>
    ) : order.refundBlockedBy === 'other-account' ? (
      <p className="text-sm text-muted-foreground">
        This purchase can't be refunded here right now.
      </p>
    ) : null;

  // A student who did not pay can leave; one who did can only ask for a
  // refund, so the two are never offered together.
  const leaveSection = enrolment?.paidFor ? null : (
    <Button
      className="w-full"
      variant="outline"
      onClick={() => setLeaveOpen(true)}
    >
      Leave course
    </Button>
  );

  let action: React.ReactNode;
  if (refundOnly) {
    action =
      enrolment?.status === 'dropped' ? (
        <div ref={endedRef} tabIndex={-1} className="outline-none">
          <ErrorAlert header="You're no longer enrolled">
            Your enrolment has ended.
            {order?.status === 'refunded' && order.refundedAt
              ? ` Refunded on ${formatDate(order.refundedAt)}.`
              : ''}
          </ErrorAlert>
        </div>
      ) : enrolled ? (
        refundSection
      ) : null;
  } else if (!isAuthenticated) {
    action = (
      <>
        {priceLine}
        <Button
          className="w-full"
          size="lg"
          onClick={() => setSignInOpen(true)}
        >
          {priced ? 'Sign in to buy' : 'Enrol now'}
        </Button>
      </>
    );
  } else if (enrolmentQuery.isPending) {
    action = (
      <Button className="w-full" size="lg" disabled>
        Checking your enrolment…
      </Button>
    );
  } else if (enrolment?.status === 'active') {
    action = (
      <>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">Enrolled</span>
            <span className="text-muted-foreground">
              {enrolment.progressPercent}% complete
            </span>
          </div>
          <Progress
            value={enrolment.progressPercent}
            aria-label="Course progress"
          />
        </div>
        {learnLink(
          enrolment.progressPercent > 0
            ? 'Continue learning'
            : 'Start learning',
        )}
        {refundSection}
        {leaveSection}
      </>
    );
  } else if (enrolment?.status === 'completed') {
    action = (
      <>
        <Badge
          variant="secondary"
          className="w-full justify-center gap-1.5 py-1.5 text-xs font-medium"
        >
          <CircleCheck className="size-3.5" /> Completed
          {enrolment.completedAt
            ? ` on ${formatDate(enrolment.completedAt)}`
            : ''}
        </Badge>
        {learnLink('Review course')}
        {refundSection}
        {leaveSection}
      </>
    );
  } else if (checkoutReturn.status === 'confirming') {
    action = (
      <div className="space-y-1.5" role="status">
        <p className="text-sm font-medium">Confirming your payment</p>
        <Progress aria-label="Confirming your payment" />
      </div>
    );
  } else if (checkoutReturn.status === 'timed-out') {
    action = (
      <>
        <ErrorAlert type="info" header="Still confirming">
          Your payment is still being confirmed. It is not lost: refresh in a
          minute.
        </ErrorAlert>
        <Button
          className="w-full"
          size="lg"
          variant="outline"
          onClick={() => window.location.reload()}
        >
          Refresh
        </Button>
      </>
    );
  } else if (enrolment?.status === 'dropped') {
    // A refunded student, or one who left, can buy a priced course again, or enrol
    // again in a free one (the API restores the enrolment, progress intact).
    action = (
      <>
        <div ref={endedRef} tabIndex={-1} className="outline-none">
          <ErrorAlert header="You're no longer enrolled">
            Your enrolment has ended.
            {order?.status === 'refunded' && order.refundedAt
              ? ` Refunded on ${formatDate(order.refundedAt)}.`
              : ''}
          </ErrorAlert>
        </div>
        {priced ? (
          buy()
        ) : (
          <PendingButton
            className="w-full"
            size="lg"
            pending={enrol.isPending}
            pendingLabel="Enrolling…"
            onClick={() => enrol.mutate({ courseId })}
          >
            Enrol now
          </PendingButton>
        )}
      </>
    );
  } else if (priced) {
    action = (
      <>
        {priceLine}
        {checkoutReturn.result === 'cancelled' ? (
          <ErrorAlert type="info" header="Payment cancelled">
            Payment cancelled. You have not been charged.
          </ErrorAlert>
        ) : null}
        {buy()}
      </>
    );
  } else {
    action = (
      <>
        {priceLine}
        <PendingButton
          className="w-full"
          size="lg"
          pending={enrol.isPending}
          pendingLabel="Enrolling…"
          onClick={() => enrol.mutate({ courseId })}
        >
          Enrol now
        </PendingButton>
      </>
    );
  }

  return (
    <>
      {isAuthenticated && enrolmentQuery.isError ? (
        <ErrorAlert
          type="error"
          header="Couldn't check your enrolment"
          onRetry={() => enrolmentQuery.refetch()}
        >
          {apiErrorMessage(enrolmentQuery.error)}
        </ErrorAlert>
      ) : null}
      {action}
      {enrol.isError ? (
        <ErrorAlert type="error" header="Couldn't enrol you">
          {enrolErrorMessage(enrol.error)}
        </ErrorAlert>
      ) : null}
      {checkout.isError && !isPaymentsUnavailable(checkout.error) ? (
        <ErrorAlert
          type="error"
          header={
            attemptWasFree ? "Couldn't enrol you" : "Couldn't start payment"
          }
        >
          {apiErrorMessage(checkout.error)}
        </ErrorAlert>
      ) : null}

      {continueTo ? (
        <Dialog open={enrolledOpen} onOpenChange={setEnrolledOpen}>
          <DialogContent
            onCloseAutoFocus={(event) => {
              const target = learnLinkRef.current;
              if (target) {
                event.preventDefault();
                target.focus();
              }
            }}
          >
            <DialogHeader>
              <DialogTitle className="text-center">You're enrolled</DialogTitle>
              <DialogDescription className="text-center [overflow-wrap:anywhere]">
                You can now take all of {courseTitle}.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="sm:justify-center">
              <Button asChild>
                <Link
                  to="/learn/$courseId/lesson/$lessonId"
                  params={{ courseId, lessonId: continueTo.lessonId }}
                >
                  Start this lesson
                </Link>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      <Dialog
        open={leaveOpen}
        onOpenChange={(open) => {
          setLeaveOpen(open);
          if (!open) unenrol.reset();
        }}
      >
        <DialogContent
          onCloseAutoFocus={afterClose(leaveReturn.onCloseAutoFocus)}
        >
          <DialogHeader>
            <DialogTitle>Leave course</DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">
              Your enrolment in {courseTitle} ends. Your progress is kept.
              {pricedCourse
                ? ' This course now has a price. To come back you would need to buy it.'
                : ' You can enrol again at any time.'}
            </DialogDescription>
          </DialogHeader>
          {unenrol.isError ? (
            <ErrorAlert type="error" header="Couldn't leave the course">
              {apiErrorMessage(unenrol.error)}
            </ErrorAlert>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <PendingButton
              pending={unenrol.isPending}
              pendingLabel="Leaving…"
              onClick={() => unenrol.mutate({ courseId })}
            >
              Leave course
            </PendingButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={refundOpen}
        onOpenChange={(open) => {
          setRefundOpen(open);
          if (!open) requestRefund.reset();
        }}
      >
        <DialogContent
          onCloseAutoFocus={afterClose(refundReturn.onCloseAutoFocus)}
        >
          <DialogHeader>
            <DialogTitle>Request a refund</DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">
              {order
                ? `You will be refunded ${formatPrice(order.refundableAmount, order.currency)}. `
                : ''}
              Your access to {courseTitle} ends when the refund is confirmed.
              Your progress is kept. A course can be refunded only once: if you
              buy it again after this refund, that purchase can't be refunded.
            </DialogDescription>
          </DialogHeader>
          {requestRefund.isError ? (
            <ErrorAlert type="error" header="Couldn't request the refund">
              {apiErrorMessage(requestRefund.error)}
            </ErrorAlert>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <PendingButton
              pending={requestRefund.isPending}
              pendingLabel="Requesting…"
              onClick={() => requestRefund.mutate({ courseId })}
            >
              Request refund
            </PendingButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={signInOpen} onOpenChange={setSignInOpen}>
        <DialogContent>
          <DialogHeader>
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Sparkles className="size-6" />
            </div>
            <DialogTitle className="text-center">
              {priced ? 'Sign in to buy' : 'Sign in to enrol'}
            </DialogTitle>
            <DialogDescription className="text-center [overflow-wrap:anywhere]">
              Create or sign in to your account to {priced ? 'buy' : 'enrol in'}{' '}
              {courseTitle}.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="sm:justify-center">
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button asChild>
              <Link to="/signin" search={{ redirect: here }}>
                Continue to sign in
              </Link>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
