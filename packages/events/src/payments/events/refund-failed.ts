/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  correctRefundedAmount,
  markRefundFailed,
  publishNotification,
  reverseRefund,
} from '@discava/core-table';
import type Stripe from 'stripe';
import type { WebhookDeps } from '../webhook-deps.js';

/**
 * `refund.failed`, or `charge.refund.updated` with `status: failed`: records
 * on the order its payment intent names that the refund failed. An order still
 * `paid` gets `refundedAmount` set to what the charge says is still refunded
 * (`correctRefundedAmount`, so a failed operator refund is not counted when
 * the student asks, with `refundCorrectedAt` so the earnings ledger takes the
 * refund back), and `refundFailedAt` (`markRefundFailed`, which leaves an
 * order with no request alone). An order `charge.refunded` already moved to
 * `refunded` is undone by `reverseRefund`: it is `paid` again and the
 * enrolment is restored, and the student is told (the notification's key is
 * the order, so a repeat is a duplicate). If no refund was requested (an
 * operator's, in the Stripe dashboard) the order is restored the same way but
 * gets no `refundFailedAt` (it follows a request) but `refundCorrectedAt`, which
 * the admin's refund-failures list shows; the student is told it failed and
 * their access is back (`order.refund_failed_operator`), and it is logged. If the student bought the course
 * again, the order stays `refunded` and only gets `refundFailedAt`; the
 * student is told the money didn't come back and to contact support. An order
 * refunded automatically (`unavailable`, `duplicate`, `mismatch`) stays
 * `refunded` and gets `refundFailedAt`; no enrolment is restored (the student
 * never had one) and they are told the refund failed and to contact support.
 * An unknown order is logged and
 * answered 200; a failure is thrown, so the answer is 500 and Stripe retries.
 */
export const handleRefundFailed = async (
  event: Stripe.RefundFailedEvent | Stripe.ChargeRefundUpdatedEvent,
  deps: WebhookDeps,
): Promise<void> => {
  const refund = event.data.object;
  if (refund.status !== 'failed') {
    deps.logger.info('Ignored a refund that did not fail', {
      eventId: event.id,
      type: event.type,
      status: refund.status,
    });
    return;
  }
  const paymentIntentId =
    typeof refund.payment_intent === 'string'
      ? refund.payment_intent
      : refund.payment_intent?.id;
  const intent = paymentIntentId
    ? await deps.withStripe((stripe) =>
        stripe.paymentIntents.retrieve(paymentIntentId),
      )
    : undefined;
  const orderId = intent?.metadata?.orderId;
  const coreTable = await deps.getCoreTable();
  const order = orderId
    ? (await coreTable.entities.order.get({ orderId }).go()).data
    : null;
  if (!orderId || !order) {
    deps.logger.error('Failed refund for an unknown order', {
      eventId: event.id,
      type: event.type,
      orderId,
    });
    return;
  }
  const now = deps.now();
  let outcome: Awaited<ReturnType<typeof reverseRefund>> | 'marked';
  if (order.status === 'refunded') {
    outcome = await reverseRefund({ coreTable, order, now });
  } else {
    const chargeId =
      typeof refund.charge === 'string' ? refund.charge : refund.charge?.id;
    const charge = chargeId
      ? await deps.withStripe((stripe) => stripe.charges.retrieve(chargeId))
      : undefined;
    if (charge) {
      await correctRefundedAmount({
        coreTable,
        order,
        refundedTotal: charge.amount_refunded,
        now,
      });
    } else {
      deps.logger.warn('Failed refund names no charge; refundedAmount kept', {
        eventId: event.id,
        type: event.type,
        orderId,
      });
    }
    outcome = (await markRefundFailed({ coreTable, order, now })) && 'marked';
  }
  if (!outcome) return;
  if (outcome === 'operator') {
    // `refundFailedAt` follows a request, so it is not set; the order carries
    // `refundCorrectedAt` and the admin's refund-failures list shows it.
    deps.logger.warn('A refund made outside Discava failed; order restored', {
      eventId: event.id,
      type: event.type,
      orderId,
    });
  }
  if (outcome !== 'marked') {
    // A publish error is not caught: the delivery fails and Stripe redelivers.
    await publishNotification(coreTable, {
      type: {
        operator: 'order.refund_failed_operator',
        reversed: 'order.refund_failed',
        repurchased: 'order.refund_failed_repurchased',
        automatic: 'order.refund_failed_automatic',
      }[outcome],
      userId: order.userId,
      params: { courseTitle: order.courseTitle, courseId: order.courseId },
      dedupeKey: orderId,
      occurredAt: now,
    });
  }
  deps.logger.info('Refund failure recorded', {
    eventId: event.id,
    type: event.type,
    orderId,
  });
};
