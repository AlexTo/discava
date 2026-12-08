/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderWithInstructorApi } from '../../../../../../../../test/render-with-instructor-api';
import { GradingForm } from './grading-form';

const submission = {
  state: 'returned' as const,
  version: 2,
  reviewRevision: 1,
  points: 8,
  pointsOutOf: 10,
};

const draftKey = 'discava:grading-draft:c1:i1:u1';

afterEach(() => localStorage.clear());

const render = () =>
  renderWithInstructorApi(
    <GradingForm
      courseId="c1"
      contentItemId="i1"
      userId="u1"
      maxPoints={10}
      submission={submission}
    />,
    {
      handlers: { 'assignmentSubmission.amendGrade': () => ({}) },
    },
  );

describe('GradingForm focus', () => {
  it('moves focus to Points on Edit grade, and back to Edit grade on Cancel', async () => {
    const { user } = render();

    await user.click(screen.getByRole('button', { name: 'Edit grade' }));
    await waitFor(() => expect(screen.getByLabelText('Points')).toHaveFocus());

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Edit grade' })).toHaveFocus(),
    );
  });

  it('focuses the Returned summary and says "Grade returned" after saving', async () => {
    const { user } = render();

    await user.click(screen.getByRole('button', { name: 'Edit grade' }));
    await user.click(screen.getByRole('button', { name: 'Save grade' }));

    expect(await screen.findByText('Grade returned')).toBeVisible();
    await waitFor(() =>
      expect(screen.getByText(/^Returned: 8 \/ 10/).closest('p')).toHaveFocus(),
    );
  });

  it('says a resubmission was requested, not "Grade returned"', async () => {
    const { user } = renderWithInstructorApi(
      <GradingForm
        courseId="c1"
        contentItemId="i1"
        userId="u1"
        maxPoints={10}
        submission={{ ...submission, state: 'submitted' as const }}
      />,
      {
        handlers: { 'assignmentSubmission.requestResubmission': () => ({}) },
      },
    );

    await user.type(screen.getByLabelText('Feedback'), 'Add sources');
    await user.click(
      screen.getByRole('button', { name: 'Request resubmission' }),
    );

    expect(await screen.findByText('Resubmission requested')).toBeVisible();
    expect(screen.queryByText('Grade returned')).not.toBeInTheDocument();
  });
});

describe('GradingForm draft', () => {
  const settle = () => act(() => new Promise((done) => setTimeout(done, 700)));

  it('stores no draft just for viewing a returned submission', async () => {
    const first = render();
    await settle();
    expect(localStorage.getItem(draftKey)).toBeNull();
    first.unmount();

    render();
    expect(
      screen.getByRole('button', { name: 'Edit grade' }),
    ).toBeInTheDocument();
  });

  it('shows the summary when a leftover draft only repeats the saved grade', () => {
    localStorage.setItem(draftKey, JSON.stringify({ points: '8' }));
    render();
    expect(
      screen.getByRole('button', { name: 'Edit grade' }),
    ).toBeInTheDocument();
  });

  it('keeps a draft that differs from the saved grade', async () => {
    localStorage.setItem(draftKey, JSON.stringify({ points: '9' }));
    render();
    expect(screen.getByLabelText('Points')).toHaveValue(9);
    await settle();
    expect(localStorage.getItem(draftKey)).toBe(
      JSON.stringify({ points: '9' }),
    );
  });
});
