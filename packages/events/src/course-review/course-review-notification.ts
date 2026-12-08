/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Logger } from '@aws-lambda-powertools/logger';
import { injectLambdaContext } from '@aws-lambda-powertools/logger/middleware';
import { Metrics, MetricUnit } from '@aws-lambda-powertools/metrics';
import { logMetrics } from '@aws-lambda-powertools/metrics/middleware';
import { parser } from '@aws-lambda-powertools/parser/middleware';
import { DynamoDBStreamSchema } from '@aws-lambda-powertools/parser/schemas';
import { Tracer } from '@aws-lambda-powertools/tracer';
import { captureLambdaHandler } from '@aws-lambda-powertools/tracer/middleware';
import { createCoreTableService } from '@discava/core-table';
import middy from '@middy/core';
import type { z } from 'zod';
import {
  type EmailMessage,
  EmailPermanentError,
  sendEmail,
} from '../notifications/email.js';
import { sqsToStreamRecords } from '../router/sqs-stream-records.js';

process.env.POWERTOOLS_METRICS_NAMESPACE = 'CourseReviewNotification';
process.env.POWERTOOLS_SERVICE_NAME = 'CourseReviewNotification';

const tracer = new Tracer();
const logger = new Logger();
const metrics = new Metrics();

// Memoized across invocations on a warm Lambda, as in the other handlers.
let coreTablePromise: ReturnType<typeof createCoreTableService> | undefined;
const getCoreTable = () => {
  if (!coreTablePromise) {
    coreTablePromise = createCoreTableService();
  }
  return coreTablePromise;
};

type Event = z.infer<typeof DynamoDBStreamSchema>;
type CoreTable = Awaited<ReturnType<typeof createCoreTableService>>;

export interface CourseReviewNotificationConfig {
  /** Unset: the stage has no sender, so nothing is sent. */
  fromAddress?: string;
  /** The stage's `courseReview.notifyEmails`. */
  recipients: readonly string[];
  adminPortalUrl: string;
}

// Read on each call, not at import, so local dev can set them first.
const config = (): CourseReviewNotificationConfig => ({
  fromAddress: process.env.NOTIFICATIONS_FROM_ADDRESS || undefined,
  recipients: (process.env.COURSE_REVIEW_NOTIFY_EMAILS ?? '')
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean),
  adminPortalUrl: process.env.ADMIN_PORTAL_URL ?? '',
});

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// A line break in the subject would let a course title add headers.
const singleLine = (value: string): string =>
  value.replace(/[\r\n]+/g, ' ').trim();

/** The email that tells one recipient a course is waiting. */
export const buildSubmissionEmail = (
  course: { courseId: string; title: string },
  adminPortalUrl: string,
): Pick<EmailMessage, 'subject' | 'text' | 'html'> => {
  const title = singleLine(course.title);
  const link = `${adminPortalUrl.replace(/\/+$/, '')}/courses/${encodeURIComponent(course.courseId)}`;
  const text = `An instructor submitted "${title}" for review.\n\nOpen it in the admin portal: ${link}\n`;
  const html = `<p>An instructor submitted <strong>${escapeHtml(title)}</strong> for review.</p><p><a href="${escapeHtml(link)}">Open it in the admin portal</a></p>`;
  return { subject: `Course waiting for review: ${title}`, text, html };
};

// Emails the configured recipients about each course that entered the review
// queue. Delivery is at-least-once, so a redelivered record can send again;
// a submission that is no longer waiting (decided or withdrawn before the
// record was handled) sends nothing. One recipient's failure doesn't stop the
// others; the batch then throws so the queue delivers it again.
export const courseReviewNotification = async (
  coreTable: CoreTable,
  event: Event,
  settings: CourseReviewNotificationConfig = config(),
  send: (message: EmailMessage) => Promise<unknown> = sendEmail,
): Promise<{ sent: number; skipped: number }> => {
  let sent = 0;
  let skipped = 0;
  const failures: unknown[] = [];
  const { fromAddress, recipients, adminPortalUrl } = settings;
  for (const record of event.Records) {
    const image: Record<string, unknown> | undefined =
      record.eventName === 'INSERT' ? record.dynamodb.NewImage : undefined;
    if (
      image?.__edb_e__ !== 'courseReviewQueueEntry' ||
      !fromAddress ||
      recipients.length === 0
    ) {
      skipped++;
      continue;
    }
    try {
      const { data: course } = await coreTable.entities.course
        .get({ courseId: image.courseId as string })
        .go();
      if (!course || course.submittedForReviewAt !== image.submittedAt) {
        skipped++;
        continue;
      }
      const email = buildSubmissionEmail(course, adminPortalUrl);
      for (const to of recipients) {
        try {
          await send({ ...email, to, from: fromAddress, headers: {} });
          sent++;
        } catch (error) {
          if (error instanceof EmailPermanentError) {
            logger.error('An administrator email was rejected', {
              courseId: course.courseId,
              error,
            });
            skipped++;
          } else {
            throw error;
          }
        }
      }
    } catch (error) {
      logger.error('Failed to notify administrators of a submission', {
        error,
      });
      failures.push(error);
    }
  }
  logger.info('Handled course review submissions', {
    records: event.Records.length,
    sent,
    skipped,
    failed: failures.length,
  });
  metrics.addMetric('EmailsSent', MetricUnit.Count, sent);
  if (failures.length > 0) {
    throw failures[0];
  }
  return { sent, skipped };
};

export const handler = middy()
  .use(captureLambdaHandler(tracer))
  .use(injectLambdaContext(logger))
  .use(logMetrics(metrics))
  .use(sqsToStreamRecords())
  .use(parser({ schema: DynamoDBStreamSchema }))
  .handler(async (event) => {
    await courseReviewNotification(await getCoreTable(), event);
  });
