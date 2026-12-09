/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ApiError } from '@discava/common-web-utils/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  lessonsView,
  renderQuestions,
} from '../../../../../../test/render-questions';
import { ReportedView } from './reported-view';

const post = (extra = {}) => ({
  postId: 'r1',
  threadId: 'q1',
  kind: 'reply',
  state: 'shown',
  authorName: 'Bob K.',
  authorIsInstructor: false,
  body: 'Buy my course <b>now</b>',
  createdAt: '2026-11-17T10:00:00.000Z',
  voteCount: 0,
  mine: false,
  reportCount: 3,
  moduleId: 'm1',
  lessonId: 'l1',
  lessonTitle: 'Lesson l1',
  ...extra,
});

const ref = {
  courseId: 'c1',
  moduleId: 'm1',
  lessonId: 'l1',
  threadId: 'q1',
  postId: 'r1',
};

const render = (extra: Record<string, (input: unknown) => unknown> = {}) =>
  renderQuestions(<ReportedView courseId="c1" />, {
    instructor: {
      'course.view': () => lessonsView([{ lessonId: 'l1' }]),
      'discussion.reported': () => ({ items: [post()] }),
      ...extra,
    },
  });

describe('ReportedView', () => {
  it('shows the post, its kind, author, lesson and report count, as text', async () => {
    render();

    expect(await screen.findByText('Buy my course <b>now</b>')).toBeVisible();
    expect(screen.getByText(/Reply/)).toBeVisible();
    expect(screen.getByText(/Bob K\./)).toBeVisible();
    expect(screen.getByText(/Lesson l1/)).toBeVisible();
    expect(screen.getByText(/3 reports/)).toBeVisible();
  });

  it('wraps a lesson title with a long word', async () => {
    const long = 'w'.repeat(70);
    renderQuestions(<ReportedView courseId="c1" />, {
      instructor: {
        'course.view': () => lessonsView([{ lessonId: 'l1' }]),
        'discussion.reported': () => ({
          items: [post({ lessonTitle: `Lesson ${long}` })],
        }),
      },
    });

    expect(await screen.findByText(new RegExp(long))).toHaveClass(
      '[overflow-wrap:anywhere]',
    );
  });

  it('names no reporter', async () => {
    const { container } = render({
      'discussion.reported': () => ({
        items: [post({ reportedBy: ['u1'], reporterName: 'Reporter R.' })],
      }),
    });
    await screen.findByText(/3 reports/);
    expect(container).not.toHaveTextContent(/Reporter R\.|reported by/i);
  });

  it('hides the post', async () => {
    const { user, calls } = render({ 'discussion.hide': () => post() });

    await user.click(await screen.findByRole('button', { name: 'Hide' }));

    expect(calls.find((c) => c.path === 'discussion.hide')?.input).toEqual(ref);
  });

  it('dismisses the reports', async () => {
    const { user, calls } = render({
      'discussion.dismissReports': () => post(),
    });

    await user.click(
      await screen.findByRole('button', { name: 'Dismiss reports' }),
    );

    expect(
      calls.find((c) => c.path === 'discussion.dismissReports')?.input,
    ).toEqual(ref);
  });

  it('deletes only after a confirmation, and refreshes the list', async () => {
    const { user, calls } = render({ 'discussion.remove': () => post() });

    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(calls.some((c) => c.path === 'discussion.remove')).toBe(false);
    expect(screen.getByText('Delete this reply?')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Delete reply' }));

    expect(calls.find((c) => c.path === 'discussion.remove')?.input).toEqual(
      ref,
    );
    await screen.findByText('Buy my course <b>now</b>');
    expect(
      calls.filter((c) => c.path === 'discussion.reported').length,
    ).toBeGreaterThan(1);
  });

  it('announces the result and moves focus to the next row, then the heading', async () => {
    const dismissed: string[] = [];
    const { user } = render({
      'discussion.reported': () => ({
        items: [
          post({ postId: 'r1', body: 'First post' }),
          post({ postId: 'r2', body: 'Second post' }),
        ].filter((p) => !dismissed.includes(p.postId)),
      }),
      'discussion.dismissReports': (input) => {
        dismissed.push((input as { postId: string }).postId);
        return post();
      },
    });

    const rows = await screen.findAllByRole('listitem');
    await user.click(
      within(rows[0]).getByRole('button', { name: 'Dismiss reports' }),
    );

    expect(await screen.findByText('Report dismissed')).toBeVisible();
    await waitFor(() =>
      expect(
        within(screen.getByRole('listitem')).getByRole('button', {
          name: 'Hide',
        }),
      ).toHaveFocus(),
    );

    await user.click(screen.getByRole('button', { name: 'Dismiss reports' }));
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Reported posts' }),
      ).toHaveFocus(),
    );
  });

  it('shows the message of a failing action', async () => {
    const { user } = render({
      'discussion.hide': () => {
        throw new ApiError('NOT_FOUND', 'That post is gone');
      },
    });

    await user.click(await screen.findByRole('button', { name: 'Hide' }));

    expect(await screen.findByText('That post is gone')).toBeVisible();
  });

  it('keeps focus on the pressed button while it runs, and after it fails', async () => {
    let fail: () => void = () => {};
    const gate = new Promise<void>((_, reject) => {
      fail = () => reject(new ApiError('PRECONDITION_FAILED', 'Try later'));
    });
    const { user } = render({ 'discussion.dismissReports': () => gate });

    const button = await screen.findByRole('button', {
      name: 'Dismiss reports',
    });
    button.focus();
    await user.keyboard('{Enter}');

    const pending = await screen.findByRole('button', { name: 'Dismissing…' });
    expect(pending).toBe(button);
    expect(pending).toHaveFocus();
    expect(pending).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Hide' })).not.toBeDisabled();

    fail();
    expect(await screen.findByText('Try later')).toBeVisible();
    const again = screen.getByRole('button', { name: 'Dismiss reports' });
    expect(again).toHaveFocus();
    expect(again).not.toHaveAttribute('aria-disabled');
  });

  it('returns focus to Delete once confirmed, while it runs and after it fails', async () => {
    let fail: () => void = () => {};
    const gate = new Promise<void>((_, reject) => {
      fail = () => reject(new ApiError('PRECONDITION_FAILED', 'Try later'));
    });
    const { user } = render({ 'discussion.remove': () => gate });

    const button = await screen.findByRole('button', { name: 'Delete' });
    button.focus();
    await user.keyboard('{Enter}');
    await user.click(
      await screen.findByRole('button', { name: 'Delete reply' }),
    );

    const pending = await screen.findByRole('button', { name: 'Deleting…' });
    expect(pending).toBe(button);
    await waitFor(() => expect(pending).toHaveFocus());

    fail();
    expect(await screen.findByText('Try later')).toBeVisible();
    const again = screen.getByRole('button', { name: 'Delete' });
    expect(again).toHaveFocus();
    expect(again).not.toHaveAttribute('aria-disabled');
  });

  it('shows the pending label only on the row that was pressed', async () => {
    const gate = new Promise<void>(() => {});
    const { user } = render({
      'discussion.reported': () => ({
        items: [
          post({ postId: 'r1', body: 'First post' }),
          post({ postId: 'r2', body: 'Second post' }),
        ],
      }),
      'discussion.hide': () => gate,
    });

    const rows = await screen.findAllByRole('listitem');
    await user.click(within(rows[0]).getByRole('button', { name: 'Hide' }));

    expect(
      await within(rows[0]).findByRole('button', { name: 'Hiding…' }),
    ).toBeVisible();
    expect(
      within(rows[1]).getByRole('button', { name: 'Hide' }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(within(rows[1]).queryByText('Hiding…')).not.toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    render({ 'discussion.reported': () => ({ items: [] }) });
    expect(await screen.findByText('No reported posts.')).toBeVisible();
  });
});
