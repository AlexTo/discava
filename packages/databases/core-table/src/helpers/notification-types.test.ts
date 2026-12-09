/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import {
  buildNotification,
  NOTIFICATION_TYPES,
  NotificationInputError,
} from './notification-types.js';

const sample = (id: string): Record<string, string> =>
  Object.fromEntries(
    NOTIFICATION_TYPES[id].params.map((name) => [name, `<${name}>`]),
  );

const ids = Object.keys(NOTIFICATION_TYPES);

/** False for a string holding a lone surrogate (`String#isWellFormed` needs ES2024 lib). */
const isWellFormed = (text: string): boolean => {
  try {
    encodeURIComponent(text);
    return true;
  } catch {
    return false;
  }
};

describe('NOTIFICATION_TYPES', () => {
  it('has the v1 types and the discussion types', () => {
    expect(ids.sort()).toEqual([
      'announcement.posted',
      'assignment.grade_updated',
      'assignment.resubmission_requested',
      'assignment.returned',
      'assignment.submissions_received',
      'certificate.issued',
      'certificate.reminder',
      'certificate.restored',
      'certificate.revoked',
      'course_review.approved',
      'course_review.changes_requested',
      'course_review.restored',
      'course_review.taken_down',
      'discussion.accepted',
      'discussion.answered',
      'discussion.reply',
      'order.refund_failed',
      'order.refund_failed_automatic',
      'order.refund_failed_operator',
      'order.refund_failed_repurchased',
      'order.refunded',
      'review.received',
    ]);
  });

  it.each(ids)('%s is keyed by its own <area>.<event> id', (id) => {
    expect(NOTIFICATION_TYPES[id].id).toBe(id);
    expect(id).toMatch(/^[a-z_]+\.[a-z_]+$/);
  });

  it('sets the email policies', () => {
    expect(
      Object.fromEntries(
        ids.map((id) => [id, NOTIFICATION_TYPES[id].emailPolicy]),
      ),
    ).toEqual({
      'assignment.returned': 'default-on',
      'assignment.resubmission_requested': 'default-on',
      'assignment.grade_updated': 'default-on',
      'assignment.submissions_received': 'default-off',
      'certificate.issued': 'default-on',
      'certificate.reminder': 'default-on',
      'certificate.revoked': 'default-on',
      'certificate.restored': 'default-on',
      'course_review.approved': 'default-on',
      'course_review.changes_requested': 'default-on',
      'course_review.taken_down': 'default-on',
      'course_review.restored': 'default-on',
      'announcement.posted': 'default-on',
      'discussion.reply': 'default-on',
      'discussion.answered': 'default-on',
      'discussion.accepted': 'default-off',
      'order.refund_failed': 'required',
      'order.refund_failed_automatic': 'required',
      'order.refund_failed_operator': 'required',
      'order.refund_failed_repurchased': 'required',
      'order.refunded': 'required',
      'review.received': 'default-off',
    });
  });
});

describe('settings names', () => {
  it('are unique among the types a user can set', () => {
    const names = Object.values(NOTIFICATION_TYPES)
      .filter((t) => t.emailPolicy !== 'never' && !t.emailPreferenceType)
      .map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('emailPreferenceType', () => {
  const followers = Object.values(NOTIFICATION_TYPES).filter(
    (type) => type.emailPreferenceType,
  );

  it('is set on the certificate reminder, following certificate.issued', () => {
    expect(NOTIFICATION_TYPES['certificate.reminder'].emailPreferenceType).toBe(
      'certificate.issued',
    );
    expect(
      NOTIFICATION_TYPES['order.refund_failed_repurchased'].emailPreferenceType,
    ).toBe('order.refund_failed');
    expect(followers.map((type) => type.id)).toEqual([
      'certificate.reminder',
      'order.refund_failed_operator',
      'order.refund_failed_repurchased',
      'order.refund_failed_automatic',
    ]);
  });

  it.each(followers.map((type) => type.id))(
    '%s names an existing type that has none itself and the same email policy',
    (id) => {
      const type = NOTIFICATION_TYPES[id];
      const named = Object.hasOwn(
        NOTIFICATION_TYPES,
        type.emailPreferenceType as string,
      )
        ? NOTIFICATION_TYPES[type.emailPreferenceType as string]
        : undefined;
      expect(named).toBeDefined();
      expect(named?.emailPreferenceType).toBeUndefined();
      expect(named?.emailPolicy).toBe(type.emailPolicy);
    },
  );
});

describe('buildNotification', () => {
  it.each(ids)('builds a title, body and link for %s', (id) => {
    const built = buildNotification(id, sample(id));

    expect(built.title.length).toBeGreaterThan(0);
    expect(built.body.length).toBeGreaterThan(0);
    expect(built.link.path.startsWith('/')).toBe(true);
    expect(['student', 'instructor', 'admin']).toContain(built.link.portal);
  });

  it('builds a type without an action as before', () => {
    expect(
      buildNotification('review.received', sample('review.received')),
    ).not.toHaveProperty('action');
  });

  it('builds the certificate notification with its two links', () => {
    expect(
      buildNotification('certificate.issued', {
        certificateId: 'ABCD-EFGH-JKLM-NPQR',
        courseTitle: 'History',
      }),
    ).toEqual({
      title: 'Your certificate for History is ready',
      body: 'You completed History. View your certificate, or add it to your LinkedIn profile so employers can see it.',
      link: { portal: 'student', path: '/certificates/ABCD-EFGH-JKLM-NPQR' },
      action: {
        label: 'Add to LinkedIn profile',
        path: '/certificates/ABCD-EFGH-JKLM-NPQR/linkedin?source=issued-email',
      },
    });
  });

  it('builds the revoked and restored certificate notifications', () => {
    const revoked = buildNotification('certificate.revoked', {
      courseId: 'c1',
      courseTitle: 'History',
      reason: 'Academic integrity',
    });
    expect(revoked.title).toBe('Your certificate for History was revoked');
    expect(revoked.body).toContain('History');
    expect(revoked.body).toContain('Academic integrity');
    expect(revoked.link).toEqual({ portal: 'student', path: '/my-learning' });

    const restored = buildNotification('certificate.restored', {
      courseId: 'c1',
      courseTitle: 'History',
    });
    expect(restored.title).toBe('Your certificate for History was restored');
    expect(restored.body).toContain('History');
    expect(restored.link).toEqual({ portal: 'student', path: '/my-learning' });
  });

  it('builds the four course review notifications, linking to the course editor', () => {
    const base = { courseId: 'c1', courseTitle: 'History' };
    const link = { portal: 'instructor', path: '/my-courses/c1' };
    const approved = buildNotification('course_review.approved', base);
    expect(approved.title).toContain('History');
    expect(approved.link).toEqual(link);
    const restored = buildNotification('course_review.restored', base);
    expect(restored.title).toContain('History');
    expect(restored.link).toEqual(link);
    for (const id of [
      'course_review.changes_requested',
      'course_review.taken_down',
    ]) {
      const built = buildNotification(id, { ...base, message: 'Add a lesson' });
      expect(built.title).toContain('History');
      expect(built.body).toContain('Add a lesson');
      expect(built.link).toEqual(link);
    }
  });

  it('has its own email preference for each course review type', () => {
    for (const id of ids.filter((i) => i.startsWith('course_review.'))) {
      expect(NOTIFICATION_TYPES[id].emailPolicy).toBe('default-on');
      expect(NOTIFICATION_TYPES[id].emailPreferenceType).toBeUndefined();
    }
  });

  it('puts a message with markup and a link into the body as plain text', () => {
    const message = 'See <b>this</b> at https://example.com/x?a=1&b=2';
    for (const id of [
      'course_review.changes_requested',
      'course_review.taken_down',
    ]) {
      const built = buildNotification(id, {
        courseId: 'c1',
        courseTitle: 'History',
        message,
      });
      expect(built.body).toContain(message);
      expect(NOTIFICATION_TYPES[id].params).toContain('message');
    }
  });

  it.each(['certificate.revoked', 'certificate.restored'])(
    '%s fits a very long course title',
    (id) => {
      const built = buildNotification(id, {
        courseId: 'c1',
        courseTitle: 'T'.repeat(300),
        reason: 'Academic integrity',
      });
      expect(built.title.length).toBeLessThanOrEqual(120);
      expect(built.body.length).toBeLessThanOrEqual(500);
    },
  );

  it('builds the certificate reminder, with the reminder-email source', () => {
    expect(
      buildNotification('certificate.reminder', {
        certificateId: 'ABCD-EFGH-JKLM-NPQR',
        courseTitle: 'History',
      }),
    ).toEqual({
      title: 'Add your History certificate to LinkedIn',
      body: "Your certificate for History isn't on your LinkedIn profile yet, as far as we can tell. Adding it takes one click.",
      link: { portal: 'student', path: '/certificates/ABCD-EFGH-JKLM-NPQR' },
      action: {
        label: 'Add to LinkedIn profile',
        path: '/certificates/ABCD-EFGH-JKLM-NPQR/linkedin?source=reminder-email',
      },
    });
  });

  it('cuts an action label to 60 characters', () => {
    const original = NOTIFICATION_TYPES['review.received'].build;
    NOTIFICATION_TYPES['review.received'].build = (p) => ({
      ...original(p),
      action: { label: 'x'.repeat(100), path: '/a' },
    });
    try {
      const { action } = buildNotification(
        'review.received',
        sample('review.received'),
      );
      expect(action?.label).toHaveLength(60);
      expect(action?.path).toBe('/a');
    } finally {
      NOTIFICATION_TYPES['review.received'].build = original;
    }
  });

  it('links an assignment return to the lesson', () => {
    expect(
      buildNotification('assignment.returned', {
        courseId: 'c1',
        lessonId: 'l1',
        assignmentTitle: 'A',
        courseTitle: 'C',
      }).link,
    ).toEqual({ portal: 'student', path: '/learn/c1/lesson/l1' });
  });

  it.each([
    ['assignment.resubmission_requested', 'Resubmission requested: "A"'],
    ['assignment.grade_updated', 'Your grade for "A" was updated'],
  ])('builds %s for the student', (id, title) => {
    const built = buildNotification(id, {
      courseId: 'c1',
      lessonId: 'l1',
      assignmentTitle: 'A',
      courseTitle: 'C',
    });

    expect(built.title).toBe(title);
    expect(built.link).toEqual({
      portal: 'student',
      path: '/learn/c1/lesson/l1',
    });
  });

  it('links new submissions to the instructor list, naming the course', () => {
    const built = buildNotification('assignment.submissions_received', {
      courseId: 'c1',
      contentItemId: 'i1',
      assignmentTitle: 'A',
      courseTitle: 'C',
    });

    expect(built.title).toBe('New submissions to "A"');
    expect(built.body).toContain('C');
    expect(built.link).toEqual({
      portal: 'instructor',
      path: '/my-courses/c1/assignments/i1/submissions',
    });
  });

  it('links an announcement to the course home', () => {
    expect(
      buildNotification('announcement.posted', {
        courseId: 'c1',
        courseTitle: 'C',
        announcementTitle: 'A',
        excerpt: 'E',
      }).link,
    ).toEqual({ portal: 'student', path: '/learn/c1/home' });
  });

  it.each(['discussion.reply', 'discussion.answered', 'discussion.accepted'])(
    '%s has complete params, a lesson link and fits long names',
    (id) => {
      const params = {
        courseId: 'c1',
        lessonId: 'l1',
        authorName: 'N'.repeat(300),
        excerpt: 'E'.repeat(140),
      };
      expect(NOTIFICATION_TYPES[id].params.every((n) => n in params)).toBe(
        true,
      );
      const built = buildNotification(id, params);
      expect(built.link).toEqual({
        portal: 'student',
        path: '/learn/c1/lesson/l1',
      });
      expect(built.title.length).toBeLessThanOrEqual(120);
      expect(built.body.length).toBeLessThanOrEqual(500);
    },
  );

  it('tells a student their refund went through and links to the course', () => {
    expect(NOTIFICATION_TYPES['order.refunded'].params).toEqual([
      'courseTitle',
      'courseId',
      'amount',
    ]);
    const built = buildNotification('order.refunded', {
      courseTitle: 'Algebra',
      courseId: 'c1',
      amount: '$49.00',
    });
    expect(built.title).toContain('Algebra');
    expect(built.body).toContain('$49.00');
    expect(built.link).toEqual({ portal: 'student', path: '/learn/c1' });
  });

  it('links a review to the instructor portal', () => {
    expect(
      buildNotification('review.received', {
        courseId: 'c1',
        courseTitle: 'C',
        rating: '5',
      }).link,
    ).toEqual({ portal: 'instructor', path: '/my-courses/c1/reviews' });
  });

  it('throws on an unknown type', () => {
    expect(() => buildNotification('nope.nothing', {})).toThrow(
      NotificationInputError,
    );
  });

  it.each(ids)('throws on a missing param for %s', (id) => {
    for (const name of NOTIFICATION_TYPES[id].params) {
      const { [name]: _, ...rest } = sample(id);
      expect(() => buildNotification(id, rest)).toThrow(NotificationInputError);
    }
  });

  it('throws on an empty param', () => {
    expect(() =>
      buildNotification('assignment.returned', {
        ...sample('assignment.returned'),
        courseId: '',
      }),
    ).toThrow(NotificationInputError);
  });

  it('throws on a non-string param', () => {
    expect(() =>
      buildNotification('review.received', {
        ...sample('review.received'),
        rating: 5 as never,
      }),
    ).toThrow(NotificationInputError);
  });

  it('truncates the title to 120 and the body to 500 characters with an ellipsis', () => {
    const long = 'x'.repeat(1000);
    const built = buildNotification('announcement.posted', {
      courseId: 'c1',
      courseTitle: long,
      announcementTitle: long,
      excerpt: long,
    });

    expect(built.title).toHaveLength(120);
    expect(built.title.endsWith('…')).toBe(true);
    expect(built.body).toHaveLength(500);
    expect(built.body.endsWith('…')).toBe(true);
  });

  it.each([
    ['a surrogate pair', '😀'],
    ['a family emoji', '👨‍👩‍👧‍👦'],
    ['a flag', '🇳🇿'],
  ])('never splits %s when cutting the title or body', (_name, emoji) => {
    for (let pad = 112; pad <= 125; pad += 1) {
      const built = buildNotification('announcement.posted', {
        courseId: 'c1',
        courseTitle: 'C',
        announcementTitle: `${'a'.repeat(pad)}${emoji}${'b'.repeat(10)}`,
        excerpt: `${'e'.repeat(pad + 380)}${emoji}${'b'.repeat(10)}`,
      });

      expect(isWellFormed(built.title)).toBe(true);
      expect(built.title.length).toBeLessThanOrEqual(120);
      expect(built.title.endsWith('…')).toBe(true);
      expect(built.title).not.toContain('\ud83d…');
      expect(isWellFormed(built.body)).toBe(true);
      expect(built.body.length).toBeLessThanOrEqual(500);
      expect(built.body.endsWith('…')).toBe(true);
    }
  });

  it('cuts an overlong param inside a title between whole characters', () => {
    const built = buildNotification('certificate.issued', {
      certificateId: 'x',
      courseTitle: `${'a'.repeat(58)}😀 tail`,
    });

    expect(isWellFormed(built.title)).toBe(true);
    expect(built.title).toContain(`${'a'.repeat(58)}…`);
  });

  it.each([
    ['certificate.issued', { certificateId: 'x' }, 'is ready'],
    ['certificate.revoked', { courseId: 'c1', reason: 'r' }, 'was revoked'],
    ['certificate.restored', { courseId: 'c1' }, 'was restored'],
    ['order.refund_failed', { courseId: 'c1' }, 'failed'],
  ])(
    'keeps the outcome of %s visible with a long course title',
    (type, params, outcome) => {
      const built = buildNotification(type, {
        ...params,
        courseTitle: 'y'.repeat(150),
      });

      expect(built.title.endsWith(outcome)).toBe(true);
      expect(built.title.length).toBeLessThanOrEqual(120);
      expect(built.title).toContain('…');
    },
  );

  it('leaves short text alone', () => {
    const built = buildNotification('discussion.reply', {
      courseId: 'c1',
      lessonId: 'l1',
      authorName: 'Bob',
      excerpt: 'Hello',
    });
    expect(built.title).not.toContain('…');
    expect(built.body).not.toContain('…');
  });

  it.each(ids)('%s ignores a param the type does not declare', (id) => {
    const built = buildNotification(id, {
      ...sample(id),
      surprise: 'SURPRISE',
    });
    expect(JSON.stringify(built)).not.toContain('SURPRISE');
  });
});
