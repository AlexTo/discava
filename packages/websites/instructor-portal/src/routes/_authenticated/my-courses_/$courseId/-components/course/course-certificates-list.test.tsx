/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  type Handler,
  renderWithInstructorApi,
} from '../../../../../../test/render-with-instructor-api';
import { CourseCertificatesList } from './course-certificates-list';

const COURSE_ID = 'course-1';

const valid = {
  certificateId: 'AAAA-BBBB-CCCC',
  learnerName: 'Sam Learner',
  completedAt: '2026-11-10T10:00:00.000Z',
  issuedAt: '2026-11-10T10:00:00.000Z',
  status: 'valid',
  canRestore: false,
};
const revoked = {
  certificateId: 'DDDD-EEEE-FFFF',
  learnerName: 'Bo Learner',
  completedAt: '2026-11-09T10:00:00.000Z',
  issuedAt: '2026-11-09T10:00:00.000Z',
  status: 'revoked',
  revokedAt: '2026-11-12T10:00:00.000Z',
  revocationReason: 'academic-integrity',
  revokedByRole: 'instructor',
  canRestore: true,
};
const adminRevoked = {
  ...revoked,
  certificateId: 'GGGG-HHHH-IIII',
  learnerName: 'Al Learner',
  revocationReason: 'refunded',
  revokedByRole: 'admin',
  canRestore: false,
};

const render = (handlers: Record<string, Handler> = {}) =>
  renderWithInstructorApi(<CourseCertificatesList courseId={COURSE_ID} />, {
    handlers: {
      'certificate.list': () => ({ items: [valid, revoked, adminRevoked] }),
      ...handlers,
    },
  });

const rowOf = (name: string) => screen.getByText(name).closest('tr')!;

describe('CourseCertificatesList', () => {
  afterEach(() => vi.restoreAllMocks());

  it('writes dates the portal way whatever the browser locale', async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
    vi.spyOn(Date.prototype, 'toLocaleDateString').mockReturnValue(
      '11/10/2026',
    );
    const { user } = render({
      'certificate.history': () => [
        {
          type: 'revoked',
          occurredAt: '2026-11-12T10:00:00.000Z',
          reason: 'other',
          actorRole: 'instructor',
          actorName: 'Ines Instructor',
        },
      ],
    });

    await screen.findByText('Sam Learner');
    expect(
      within(rowOf('Sam Learner')).getByText(/^1[01] Nov 2026$/),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Show history for Bo Learner' }),
    );
    expect(await screen.findByText(/by Ines Instructor/)).toHaveTextContent(
      /Revoked on 1[23] Nov 2026 by/,
    );
  });

  it('shows the table with statuses', async () => {
    render();

    await screen.findByText('Sam Learner');
    expect(within(rowOf('Sam Learner')).getByText('Valid')).toBeInTheDocument();
    expect(
      within(rowOf('Bo Learner')).getByText(
        /Revoked on .*: Academic integrity/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('AAAA-BBBB-CCCC')).toBeInTheDocument();
  });

  it('says when there are none', async () => {
    render({ 'certificate.list': () => ({ items: [] }) });

    expect(await screen.findByText('No certificates yet')).toBeInTheDocument();
  });

  it('loads the next page', async () => {
    const { calls, user } = render({
      'certificate.list': (input: { cursor?: string }) =>
        input.cursor
          ? { items: [adminRevoked] }
          : { items: [valid], nextCursor: 'next' },
    });

    await user.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('Al Learner')).toBeInTheDocument();
    expect(calls).toContainEqual({
      path: 'certificate.list',
      input: expect.objectContaining({ courseId: COURSE_ID, cursor: 'next' }),
    });
  });

  it('revokes with a reason, without Order refunded', async () => {
    const { calls, user } = render({ 'certificate.revoke': () => revoked });

    await user.click(
      await screen.findByRole('button', {
        name: "Revoke Sam Learner's certificate",
      }),
    );
    expect(
      screen.getByText(
        'The public page will say this certificate has been revoked, and the student will be told.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('option', { name: 'Order refunded' }),
    ).not.toBeInTheDocument();
    await user.selectOptions(
      screen.getByLabelText('Reason'),
      'issued-in-error',
    );
    await user.click(
      screen.getByRole('button', { name: 'Revoke certificate' }),
    );

    await waitFor(() =>
      expect(calls).toContainEqual({
        path: 'certificate.revoke',
        input: {
          courseId: COURSE_ID,
          certificateId: 'AAAA-BBBB-CCCC',
          reason: 'issued-in-error',
        },
      }),
    );
  });

  it('needs a note for Other and limits it to 500 characters', async () => {
    const { calls, user } = render({ 'certificate.revoke': () => revoked });

    await user.click(
      await screen.findByRole('button', {
        name: "Revoke Sam Learner's certificate",
      }),
    );
    await user.selectOptions(screen.getByLabelText('Reason'), 'other');
    const submit = screen.getByRole('button', { name: 'Revoke certificate' });
    expect(submit).toBeEnabled();
    expect(screen.getByLabelText('Note')).toHaveAttribute('maxlength', '500');
    await user.click(submit);
    expect(await screen.findByText(/Add a note explaining why/)).toBeVisible();
    expect(screen.getByLabelText('Note')).toHaveFocus();
    expect(screen.getByLabelText('Note')).toBeInvalid();
    expect(calls.some((call) => call.path === 'certificate.revoke')).toBe(
      false,
    );
    await user.type(screen.getByLabelText('Note'), 'Shared answers');
    await user.click(submit);

    await waitFor(() =>
      expect(calls).toContainEqual({
        path: 'certificate.revoke',
        input: {
          courseId: COURSE_ID,
          certificateId: 'AAAA-BBBB-CCCC',
          reason: 'other',
          note: 'Shared answers',
        },
      }),
    );
  });

  it('cancels without calling the API', async () => {
    const { calls, user } = render();

    await user.click(
      await screen.findByRole('button', {
        name: "Revoke Sam Learner's certificate",
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(calls.filter((c) => c.path === 'certificate.revoke')).toEqual([]);
  });

  it('shows a failure in the dialog and leaves the row', async () => {
    const { user } = render({
      'certificate.revoke': () => {
        throw new ApiError('FORBIDDEN', 'Not allowed');
      },
    });

    await user.click(
      await screen.findByRole('button', {
        name: "Revoke Sam Learner's certificate",
      }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Revoke certificate' }),
    );

    expect(
      await screen.findByText("Couldn't revoke the certificate"),
    ).toBeInTheDocument();
    expect(within(rowOf('Sam Learner')).getByText('Valid')).toBeInTheDocument();
  });

  it('restores after confirmation', async () => {
    const { calls, user } = render({ 'certificate.restore': () => valid });

    await user.click(
      await screen.findByRole('button', {
        name: "Restore Bo Learner's certificate",
      }),
    );
    expect(calls.filter((c) => c.path === 'certificate.restore')).toEqual([]);
    await user.click(
      screen.getByRole('button', { name: 'Restore certificate' }),
    );

    await waitFor(() =>
      expect(calls).toContainEqual({
        path: 'certificate.restore',
        input: { courseId: COURSE_ID, certificateId: 'DDDD-EEEE-FFFF' },
      }),
    );
  });

  it('moves focus to Restore and announces after revoking', async () => {
    let done = false;
    const { user } = render({
      'certificate.list': () => ({
        items: [
          done ? { ...valid, status: 'revoked', canRestore: true } : valid,
        ],
      }),
      'certificate.revoke': () => {
        done = true;
        return revoked;
      },
    });

    await user.click(
      await screen.findByRole('button', {
        name: "Revoke Sam Learner's certificate",
      }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Revoke certificate' }),
    );

    expect(
      await screen.findByRole('button', {
        name: "Restore Sam Learner's certificate",
      }),
    ).toHaveFocus();
    expect(
      await screen.findByText("Sam Learner's certificate revoked."),
    ).toBeInTheDocument();
  });

  it('announces each of two revokes in a row', async () => {
    const second = {
      ...valid,
      certificateId: 'JJJJ-KKKK-LLLL',
      learnerName: 'Di Learner',
    };
    const done = new Set<string>();
    const { user } = render({
      'certificate.list': () => ({
        items: [valid, second].map((item) =>
          done.has(item.certificateId)
            ? { ...item, status: 'revoked', canRestore: true }
            : item,
        ),
      }),
      'certificate.revoke': (input: { certificateId: string }) => {
        done.add(input.certificateId);
        return revoked;
      },
    });

    for (const name of ['Sam Learner', 'Di Learner']) {
      await user.click(
        await screen.findByRole('button', {
          name: `Revoke ${name}'s certificate`,
        }),
      );
      await user.click(
        screen.getByRole('button', { name: 'Revoke certificate' }),
      );
      expect(
        await screen.findByText(`${name}'s certificate revoked.`),
      ).toBeInTheDocument();
    }
  });

  it('moves focus to Revoke and announces after restoring', async () => {
    let done = false;
    const { user } = render({
      'certificate.list': () => ({
        items: [done ? { ...revoked, status: 'valid' } : revoked],
      }),
      'certificate.restore': () => {
        done = true;
        return valid;
      },
    });

    await user.click(
      await screen.findByRole('button', {
        name: "Restore Bo Learner's certificate",
      }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Restore certificate' }),
    );

    expect(
      await screen.findByRole('button', {
        name: "Revoke Bo Learner's certificate",
      }),
    ).toHaveFocus();
    expect(
      await screen.findByText("Bo Learner's certificate restored."),
    ).toBeInTheDocument();
  });

  it('offers no Restore when an administrator revoked it', async () => {
    render();

    await screen.findByText('Al Learner');
    expect(
      within(rowOf('Al Learner')).getByText('Revoked by an administrator'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: "Restore Al Learner's certificate",
      }),
    ).not.toBeInTheDocument();
  });

  it("opens a row's history", async () => {
    const { calls, user } = render({
      'certificate.history': () => [
        {
          type: 'revoked',
          occurredAt: '2026-11-12T10:00:00.000Z',
          reason: 'other',
          note: 'Copied work',
          actorRole: 'instructor',
          actorName: 'Ines Instructor',
        },
      ],
    });

    await user.click(
      await screen.findByRole('button', {
        name: 'Show history for Bo Learner',
      }),
    );

    expect(await screen.findByText(/by Ines Instructor/)).toHaveTextContent(
      'Note: Copied work',
    );
    expect(calls).toContainEqual({
      path: 'certificate.history',
      input: { courseId: COURSE_ID, certificateId: 'DDDD-EEEE-FFFF' },
    });
  });
});
