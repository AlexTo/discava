/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { Logger } from '@aws-lambda-powertools/logger';
import { injectLambdaContext } from '@aws-lambda-powertools/logger/middleware';
import { Metrics } from '@aws-lambda-powertools/metrics';
import { logMetrics } from '@aws-lambda-powertools/metrics/middleware';
import { Tracer } from '@aws-lambda-powertools/tracer';
import { captureLambdaHandler } from '@aws-lambda-powertools/tracer/middleware';
import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { resolveLessonMediaBucketName } from '@discava/common-server-utils/lesson-media-bucket';
import { s3ClientConfig } from '@discava/common-server-utils/local-dev';
import { REPLACED_FILE_GRACE_SECONDS } from '@discava/common-server-utils/media-keys';
import { createCoreTableService } from '@discava/core-table';
import middy from '@middy/core';
import type { Context } from 'aws-lambda';
import { z } from 'zod';

export type { Context };

process.env.POWERTOOLS_METRICS_NAMESPACE = 'TranscodeCleanup';
process.env.POWERTOOLS_SERVICE_NAME = 'TranscodeCleanup';

const tracer = new Tracer();
const logger = new Logger();
const metrics = new Metrics();
// S3Mock in local dev (#137).
const s3Client = new S3Client(s3ClientConfig());

// Same page size DeleteObjects itself caps out at.
const S3_PAGE_SIZE = 1000;

const CleanupEventSchema = z.object({
  // A course preview's folder (no lesson ids); no `target` is a content item's.
  target: z.enum(['contentItem', 'coursePreview']).optional(),
  courseId: z.string(),
  moduleId: z.string().optional(),
  lessonId: z.string().optional(),
  contentItemId: z.string().optional(),
  submissionNonce: z.string(),
  // A student's user id, for a folder of their assignment submissions: the
  // cleanup then deletes nothing while their submission's file is in it.
  keepIfCurrentFor: z.string().optional(),
  // Why the folder is cleaned up: `attempt` is a submit request's guard
  // (the request may have crashed); `retire` is a replaced file's end of life.
  purpose: z.enum(['attempt', 'retire']).optional(),
});

let coreTablePromise: ReturnType<typeof createCoreTableService> | undefined;

// Why a submission folder must be kept, if it must: it holds the student's
// current file (read consistently, so a submit that just committed is seen),
// or, for an `attempt` cleanup, the file was replaced within the time a
// download link issued for it could still work -- the folder's `retire`
// schedule deletes it later.
const keepsSubmissionFolder = async ({
  courseId,
  contentItemId,
  userId,
  prefix,
  purpose,
}: {
  courseId: string;
  contentItemId: string;
  userId: string;
  prefix: string;
  purpose?: 'attempt' | 'retire';
}): Promise<'current' | 'recently replaced' | undefined> => {
  coreTablePromise ??= createCoreTableService();
  const { entities } = await coreTablePromise;
  const { data: submission } = await entities.assignmentSubmission
    .get({ courseId, contentItemId, userId })
    .go({ consistent: true });
  if (!submission) {
    return undefined;
  }
  if (submission.file.key.startsWith(prefix)) {
    return 'current';
  }
  return purpose === 'attempt' &&
    Date.now() - Date.parse(submission.submittedAt) <
      REPLACED_FILE_GRACE_SECONDS * 1000
    ? 'recently replaced'
    : undefined;
};

// Invoked directly by an EventBridge Scheduler one-time schedule (a plain
// payload, no EventBridge envelope), scheduled when a job is canceled, a
// version is replaced or a transcode's output is orphaned.
//
// Deletes everything under one submission's own nonce-scoped folder -- see
// submitTranscodeJob's docstring (instructor-api's mediaconvert-client.ts)
// for why that folder is disjoint from whatever superseded it -- unless a
// course preview or assignment submission still holds it (checked below).
// Errors propagate so Scheduler's retry policy retries a transient failure;
// a retry is safe, as deleting an already-deleted prefix is a no-op.
export const transcodeCleanup = async (event: unknown): Promise<void> => {
  logger.info('Received event', event as Record<string, unknown>);

  const {
    target,
    courseId,
    moduleId,
    lessonId,
    contentItemId,
    submissionNonce,
    keepIfCurrentFor,
    purpose,
  } = CleanupEventSchema.parse(event);
  const bucket = await resolveLessonMediaBucketName();
  const isPreview = target === 'coursePreview';
  if (!isPreview && !(moduleId && lessonId && contentItemId)) {
    throw new Error('A content item cleanup needs its module, lesson and item');
  }
  const prefix = isPreview
    ? `courses/${courseId}/preview/${submissionNonce}/`
    : `courses/${courseId}/modules/${moduleId}/lessons/${lessonId}/content-items/${contentItemId}/${submissionNonce}/`;

  if (isPreview) {
    // A preview's folder is kept while its record still plays that version
    // (or keeps it as the one to fall back on), read consistently.
    coreTablePromise ??= createCoreTableService();
    const { entities } = await coreTablePromise;
    const { data: preview } = await entities.coursePreview
      .get({ courseId })
      .go({ consistent: true });
    const holds = (key: string | undefined) =>
      key !== undefined && key.startsWith(prefix);
    if (holds(preview?.s3Key) || holds(preview?.previousS3Key)) {
      logger.info('Keeping a preview folder still in use', { prefix });
      return;
    }
  }

  if (keepIfCurrentFor !== undefined && contentItemId !== undefined) {
    const kept = await keepsSubmissionFolder({
      courseId,
      contentItemId,
      userId: keepIfCurrentFor,
      prefix,
      purpose,
    });
    if (kept) {
      logger.info('Keeping a submission folder', { prefix, purpose, kept });
      return;
    }
  }

  if (
    !isPreview &&
    contentItemId !== undefined &&
    keepIfCurrentFor === undefined
  ) {
    // A file item's folder is kept while the item still points at it, read
    // consistently, whatever scheduled the cleanup.
    coreTablePromise ??= createCoreTableService();
    const { entities } = await coreTablePromise;
    const { data: item } = await entities.contentItem
      .get({
        courseId,
        moduleId: moduleId!,
        lessonId: lessonId!,
        contentItemId,
      })
      .go({ consistent: true });
    if (item?.type === 'file' && item.submissionNonce === submissionNonce) {
      logger.info('Keeping a file item folder still in use', { prefix });
      return;
    }
  }

  const keys: string[] = [];
  let continuationToken: string | undefined;
  do {
    const { Contents, IsTruncated, NextContinuationToken } =
      await s3Client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );
    for (const object of Contents ?? []) {
      if (object.Key !== undefined) {
        keys.push(object.Key);
      }
    }
    continuationToken = IsTruncated ? NextContinuationToken : undefined;
  } while (continuationToken !== undefined);

  if (keys.length === 0) {
    logger.info('Nothing to clean up under this job prefix', {
      bucket,
      prefix,
    });
    return;
  }

  for (let i = 0; i < keys.length; i += S3_PAGE_SIZE) {
    const batch = keys.slice(i, i + S3_PAGE_SIZE);
    const { Errors } = await s3Client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: batch.map((Key) => ({ Key })) },
      }),
    );
    // DeleteObjects can resolve with a 200 and still fail individual keys
    // -- a per-key error here doesn't raise as a rejected promise, so it
    // has to be checked explicitly. Throwing (rather than logging and
    // continuing) is what makes EventBridge Scheduler retry the whole
    // invocation, same as any other failure this handler doesn't swallow.
    if (Errors && Errors.length > 0) {
      throw new Error(
        `DeleteObjects failed for ${Errors.length} of ${batch.length} keys: ${Errors.map((error) => `${error.Key} (${error.Code})`).join(', ')}`,
      );
    }
  }

  logger.info('Deleted orphaned transcode output', {
    bucket,
    prefix,
    count: keys.length,
  });
};

export const handler = middy()
  .use(captureLambdaHandler(tracer))
  .use(injectLambdaContext(logger))
  .use(logMetrics(metrics))
  .handler(transcodeCleanup);
