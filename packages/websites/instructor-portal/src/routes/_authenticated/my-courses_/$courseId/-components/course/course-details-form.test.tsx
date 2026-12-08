/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  renderWithInstructorApi,
} from '../../../../../../test/render-with-instructor-api';
import { CourseDetailsForm } from './course-details-form';

const reported = vi.hoisted(() => ({ dirty: false }));
vi.mock('./unsaved-changes-context', () => ({
  useReportUnsavedChanges: (_section: string, dirty: boolean) => {
    reported.dirty = dirty;
  },
}));

const renderForm = (
  props: Partial<Parameters<typeof CourseDetailsForm>[0]> = {},
  update: (input: unknown) => unknown = () => ({}),
) =>
  renderWithInstructorApi(
    <CourseDetailsForm
      courseId="course-1"
      title="Intro to Maths"
      description="Numbers"
      {...props}
    />,
    { handlers: { 'course.update': update } },
  );

const save = () => screen.getByRole('button', { name: 'Save course details' });

describe('CourseDetailsForm', () => {
  it('shows the saved title and summary, clean', () => {
    renderForm();

    expect(screen.getByLabelText('Course title')).toHaveValue('Intro to Maths');
    expect(screen.getByLabelText('Course summary')).toHaveValue('Numbers');
    expect(reported.dirty).toBe(false);
  });

  it('saves a new title and summary', async () => {
    const update = vi.fn(() => ({}));
    const { user } = renderForm({}, update);

    await user.clear(screen.getByLabelText('Course title'));
    await user.type(
      screen.getByLabelText('Course title'),
      '  Intro to Algebra ',
    );
    expect(reported.dirty).toBe(true);
    await user.clear(screen.getByLabelText('Course summary'));
    await user.type(screen.getByLabelText('Course summary'), 'Letters');
    await user.click(save());

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith({
      courseId: 'course-1',
      title: 'Intro to Algebra',
      description: 'Letters',
    });
    expect(screen.getByLabelText('Course title')).toHaveValue(
      'Intro to Algebra',
    );
  });

  it('sends a blank summary so it is removed', async () => {
    const update = vi.fn(() => ({}));
    const { user } = renderForm({}, update);

    await user.clear(screen.getByLabelText('Course summary'));
    await user.click(save());

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith({
      courseId: 'course-1',
      title: 'Intro to Maths',
      description: '',
    });
  });

  it('refuses a blank title without calling the API', async () => {
    const update = vi.fn(() => ({}));
    const { user } = renderForm({}, update);

    await user.clear(screen.getByLabelText('Course title'));
    await user.type(screen.getByLabelText('Course title'), '   ');
    await user.click(save());

    expect(await screen.findByText('Enter a title')).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });

  it('shows the API error when saving fails', async () => {
    const { user } = renderForm({}, () => {
      throw new ApiError('BAD_REQUEST', 'Too long');
    });

    await user.type(screen.getByLabelText('Course title'), '!');
    await user.click(save());

    expect(
      await screen.findByText("Couldn't save the course details"),
    ).toBeInTheDocument();
    expect(screen.getByText('Too long')).toBeInTheDocument();
  });

  it('is read-only on an archived course', () => {
    renderForm({ readOnly: true });

    expect(screen.getByLabelText('Course title')).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Save course details' }),
    ).not.toBeInTheDocument();
  });
});
