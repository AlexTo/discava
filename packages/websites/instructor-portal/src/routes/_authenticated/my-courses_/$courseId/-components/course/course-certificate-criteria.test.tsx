/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ApiError,
  renderWithInstructorApi,
} from '../../../../../../test/render-with-instructor-api';
import { CourseCertificateCriteria } from './course-certificate-criteria';

const COURSE_ID = 'course-1';

const renderCriteria = (
  {
    requireQuizPass = false,
    certificatesEnabled = true,
    minUploadScorePercent,
  }: {
    requireQuizPass?: boolean;
    certificatesEnabled?: boolean;
    minUploadScorePercent?: number;
  } = {},
  handlers = {},
) =>
  renderWithInstructorApi(
    <CourseCertificateCriteria
      courseId={COURSE_ID}
      certificatesEnabled={certificatesEnabled}
      requireQuizPass={requireQuizPass}
      minUploadScorePercent={minUploadScorePercent}
    />,
    { handlers },
  );

const checkbox = () =>
  screen.getByRole('checkbox', { name: 'Require passing every quiz' });

describe('CourseCertificateCriteria', () => {
  it.each([true, false])('shows the stored value: %s', (requireQuizPass) => {
    renderCriteria({ requireQuizPass });

    expect(checkbox().checked).toBe(requireQuizPass);
  });

  it('explains what the setting applies to', () => {
    renderCriteria();

    expect(
      screen.getByText(/Quizzes with a pass mark of 0% don't count/),
    ).toBeInTheDocument();
  });

  it('saves a ticked box with course.setCertificateCriteria', async () => {
    const { calls, user } = renderCriteria(
      {},
      { 'course.setCertificateCriteria': () => ({}) },
    );

    await user.click(checkbox());

    await waitFor(() =>
      expect(calls).toEqual([
        {
          path: 'course.setCertificateCriteria',
          input: { courseId: COURSE_ID, requireQuizPass: true },
        },
      ]),
    );
  });

  it('saves an unticked box', async () => {
    const { calls, user } = renderCriteria(
      { requireQuizPass: true },
      { 'course.setCertificateCriteria': () => ({}) },
    );

    await user.click(checkbox());

    await waitFor(() =>
      expect(calls).toEqual([
        {
          path: 'course.setCertificateCriteria',
          input: { courseId: COURSE_ID, requireQuizPass: false },
        },
      ]),
    );
  });

  it('shows the message and restores the box when saving fails', async () => {
    const { user } = renderCriteria(
      {},
      {
        'course.setCertificateCriteria': () => {
          throw new ApiError('INTERNAL_SERVER_ERROR', 'Something broke');
        },
      },
    );

    await user.click(checkbox());

    expect(
      await screen.findByText("Couldn't change the certificate criteria"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Something went wrong on our side. Try again in a moment.',
      ),
    ).toBeInTheDocument();
    expect(checkbox().checked).toBe(false);
  });

  it('is disabled, keeping its value, while certificates are off', async () => {
    const { calls, user } = renderCriteria({
      certificatesEnabled: false,
      requireQuizPass: true,
    });

    expect(checkbox()).toBeDisabled();
    expect(checkbox().checked).toBe(true);
    await user.click(checkbox());
    expect(calls).toEqual([]);
  });

  describe('graded assignments', () => {
    const uploadBox = () =>
      screen.getByRole('checkbox', {
        name: 'Require graded assignments to be returned with at least',
      });
    const percent = () =>
      screen.getByRole('spinbutton', {
        name: 'Minimum assignment score, percent',
      });

    it('is off, with 60 in the field, when nothing is stored', () => {
      renderCriteria();

      expect(uploadBox().checked).toBe(false);
      expect(percent()).toHaveValue(60);
    });

    it('shows the stored percentage', () => {
      renderCriteria({ minUploadScorePercent: 75 });

      expect(uploadBox().checked).toBe(true);
      expect(percent()).toHaveValue(75);
    });

    it('sets it by ticking the box', async () => {
      const { calls, user } = renderCriteria(
        {},
        { 'course.setCertificateCriteria': () => ({}) },
      );

      await user.click(uploadBox());

      await waitFor(() =>
        expect(calls).toEqual([
          {
            path: 'course.setCertificateCriteria',
            input: {
              courseId: COURSE_ID,
              requireQuizPass: false,
              minUploadScorePercent: 60,
            },
          },
        ]),
      );
    });

    it('changes the percentage when the field loses focus', async () => {
      const { calls, user } = renderCriteria(
        { minUploadScorePercent: 60 },
        { 'course.setCertificateCriteria': () => ({}) },
      );

      await user.clear(percent());
      await user.type(percent(), '80');
      await user.tab();

      await waitFor(() =>
        expect(calls).toEqual([
          {
            path: 'course.setCertificateCriteria',
            input: {
              courseId: COURSE_ID,
              requireQuizPass: false,
              minUploadScorePercent: 80,
            },
          },
        ]),
      );
    });

    it('clears it with null by unticking the box', async () => {
      const { calls, user } = renderCriteria(
        { minUploadScorePercent: 60, requireQuizPass: true },
        { 'course.setCertificateCriteria': () => ({}) },
      );

      await user.click(uploadBox());

      await waitFor(() =>
        expect(calls).toEqual([
          {
            path: 'course.setCertificateCriteria',
            input: {
              courseId: COURSE_ID,
              requireQuizPass: true,
              minUploadScorePercent: null,
            },
          },
        ]),
      );
    });

    it.each(['0', '101', '', '5.5'])(
      'refuses %j without calling the API',
      async (typed) => {
        const { calls, user } = renderCriteria({ minUploadScorePercent: 60 });

        await user.clear(percent());
        if (typed) {
          await user.type(percent(), typed);
        }
        await user.tab();

        expect(
          await screen.findByText('Enter a whole number from 1 to 100.'),
        ).toBeInTheDocument();
        expect(calls).toEqual([]);
      },
    );

    it.each([
      ['the assignment checkbox', uploadBox, { minUploadScorePercent: 60 }],
      ['the quiz checkbox', () => checkbox(), { requireQuizPass: false }],
    ] as const)(
      'applies a click on %s made right after editing the percentage',
      async (_name, target, extra) => {
        const { calls, user } = renderCriteria(
          { minUploadScorePercent: 60, requireQuizPass: false },
          { 'course.setCertificateCriteria': () => ({}) },
        );

        await user.clear(percent());
        await user.type(percent(), '80');
        await user.click(target());

        await waitFor(() => expect(calls).toHaveLength(2));
        expect(calls[0].input).toEqual({
          courseId: COURSE_ID,
          requireQuizPass: false,
          minUploadScorePercent: 80,
        });
        expect(calls[1].input).toEqual(
          extra.requireQuizPass === false
            ? { courseId: COURSE_ID, requireQuizPass: true }
            : {
                courseId: COURSE_ID,
                requireQuizPass: false,
                minUploadScorePercent: null,
              },
        );
      },
    );

    it('keeps a quiz change that is still saving when the assignment box is clicked', async () => {
      let finishFirst: () => void = () => {};
      let first = true;
      const { calls, user } = renderCriteria(
        { minUploadScorePercent: 60, requireQuizPass: false },
        {
          'course.setCertificateCriteria': () => {
            if (!first) return {};
            first = false;
            return new Promise((resolve) => {
              finishFirst = () => resolve({});
            });
          },
        },
      );

      await user.click(checkbox());
      await user.click(uploadBox());
      finishFirst();

      await waitFor(() => expect(calls).toHaveLength(2));
      expect(calls[0].input).toEqual({
        courseId: COURSE_ID,
        requireQuizPass: true,
      });
      expect(calls[1].input).toEqual({
        courseId: COURSE_ID,
        requireQuizPass: true,
        minUploadScorePercent: null,
      });
    });

    it('applies both clicks made during one save of the percentage', async () => {
      let finishFirst: () => void = () => {};
      let first = true;
      const { calls, user } = renderCriteria(
        { minUploadScorePercent: 60, requireQuizPass: true },
        {
          'course.setCertificateCriteria': () => {
            if (!first) return {};
            first = false;
            return new Promise((resolve) => {
              finishFirst = () => resolve({});
            });
          },
        },
      );

      await user.clear(percent());
      await user.type(percent(), '80');
      await user.click(checkbox());
      await user.click(uploadBox());
      finishFirst();

      await waitFor(() => expect(calls).toHaveLength(3));
      expect(calls[0].input).toEqual({
        courseId: COURSE_ID,
        requireQuizPass: true,
        minUploadScorePercent: 80,
      });
      expect(calls[1].input).toEqual({
        courseId: COURSE_ID,
        requireQuizPass: false,
      });
      expect(calls[2].input).toEqual({
        courseId: COURSE_ID,
        requireQuizPass: false,
        minUploadScorePercent: null,
      });
    });

    it('still applies a quiz click queued behind an assignment click the score refuses', async () => {
      let finishFirst: () => void = () => {};
      let first = true;
      const { calls, user } = renderCriteria(
        { requireQuizPass: true },
        {
          'course.setCertificateCriteria': () => {
            if (!first) return {};
            first = false;
            return new Promise((resolve) => {
              finishFirst = () => resolve({});
            });
          },
        },
      );

      await user.clear(percent());
      await user.type(percent(), '0');
      await user.click(checkbox());
      await user.click(uploadBox());
      await user.click(checkbox());
      finishFirst();

      await waitFor(() => expect(calls).toHaveLength(2));
      expect(calls[0].input).toEqual({
        courseId: COURSE_ID,
        requireQuizPass: false,
      });
      expect(calls[1].input).toEqual({
        courseId: COURSE_ID,
        requireQuizPass: true,
      });
      expect(
        screen.getByText('Enter a whole number from 1 to 100.'),
      ).toBeInTheDocument();
    });

    it('is disabled while certificates are off', () => {
      renderCriteria({ certificatesEnabled: false, minUploadScorePercent: 60 });

      expect(uploadBox()).toBeDisabled();
      expect(percent()).toBeDisabled();
    });
  });
});
