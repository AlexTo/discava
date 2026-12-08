/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { EmailPermanentError } from '../notifications/email.js';
import {
  buildSubmissionEmail,
  courseReviewNotification,
} from './course-review-notification.js';

const settings = {
  fromAddress: 'no-reply@example.com',
  recipients: ['a@example.com', 'b@example.com'],
  adminPortalUrl: 'https://admin.example.com/',
};

const record = (
  eventName: string,
  entity = 'courseReviewQueueEntry',
  submittedAt = '2026-12-01T00:00:00.000Z',
) =>
  ({
    eventName,
    dynamodb: {
      NewImage: { __edb_e__: entity, courseId: 'c1', submittedAt },
    },
  }) as never;

const tableWith = (course: object | null) =>
  ({
    entities: {
      course: { get: () => ({ go: async () => ({ data: course }) }) },
    },
  }) as never;

const waiting = {
  courseId: 'c1',
  title: 'Intro <b>to</b> maths',
  submittedForReviewAt: '2026-12-01T00:00:00.000Z',
};

describe('buildSubmissionEmail', () => {
  it('escapes the title in the html and links to the course', () => {
    const email = buildSubmissionEmail(waiting, 'https://admin.example.com/');
    expect(email.html).toContain('Intro &lt;b&gt;to&lt;/b&gt; maths');
    expect(email.text).toContain('https://admin.example.com/courses/c1');
  });

  it('keeps a line break out of the subject', () => {
    const email = buildSubmissionEmail(
      { courseId: 'c1', title: 'A\r\nBcc: x@example.com' },
      'https://admin.example.com',
    );
    expect(email.subject).not.toMatch(/[\r\n]/);
  });
});

describe('courseReviewNotification', () => {
  it('emails every recipient once for a new submission', async () => {
    const send = vi.fn(async () => ({}));
    const result = await courseReviewNotification(
      tableWith(waiting),
      { Records: [record('INSERT')] } as never,
      settings,
      send,
    );
    expect(result).toEqual({ sent: 2, skipped: 0 });
    expect(send.mock.calls.map(([m]) => (m as { to: string }).to)).toEqual([
      'a@example.com',
      'b@example.com',
    ]);
  });

  it('sends nothing without recipients or a sender', async () => {
    const send = vi.fn(async () => ({}));
    for (const override of [{ recipients: [] }, { fromAddress: undefined }]) {
      await courseReviewNotification(
        tableWith(waiting),
        { Records: [record('INSERT')] } as never,
        { ...settings, ...override },
        send,
      );
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('ignores other records and a submission no longer waiting', async () => {
    const send = vi.fn(async () => ({}));
    const result = await courseReviewNotification(
      tableWith({ ...waiting, submittedForReviewAt: undefined }),
      {
        Records: [
          record('INSERT'),
          record('INSERT', 'course'),
          record('MODIFY'),
        ],
      } as never,
      settings,
      send,
    );
    expect(result).toEqual({ sent: 0, skipped: 3 });
    expect(send).not.toHaveBeenCalled();
  });

  it('skips a rejected address and still emails the rest', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new EmailPermanentError('not verified'))
      .mockResolvedValue({});
    const result = await courseReviewNotification(
      tableWith(waiting),
      { Records: [record('INSERT')] } as never,
      settings,
      send,
    );
    expect(result).toEqual({ sent: 1, skipped: 1 });
  });

  it('throws on a transient failure so the queue retries', async () => {
    const send = vi.fn().mockRejectedValue(new Error('throttled'));
    await expect(
      courseReviewNotification(
        tableWith(waiting),
        { Records: [record('INSERT')] } as never,
        settings,
        send,
      ),
    ).rejects.toThrow('throttled');
  });
});
