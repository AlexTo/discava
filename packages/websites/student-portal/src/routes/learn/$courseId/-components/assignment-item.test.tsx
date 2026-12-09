/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PlayerItem } from '../../../../hooks/use-course-player';
import {
  ApiError,
  type Handler,
  renderWithCoreApi,
} from '../../../../test/render-with-core-api';
import { AssignmentItem } from './assignment-item';

const AT = '2026-10-01T00:00:00.000Z';
const doc = (text: string) =>
  JSON.stringify({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });

const assignment = (overrides: Record<string, unknown> = {}) =>
  ({
    courseId: 'course-1',
    moduleId: 'module-1',
    lessonId: 'lesson-1',
    contentItemId: 'item-1',
    type: 'assignment',
    status: 'ready',
    title: 'Essay',
    order: 1,
    body: doc('Write 500 words'),
    maxPoints: 20,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  }) as Extract<PlayerItem, { type: 'assignment' }>;

const submission = (overrides: Record<string, unknown> = {}) => ({
  version: 1,
  status: 'submitted',
  submittedAt: '2026-11-14T10:30:00.000Z',
  late: false,
  file: { fileName: 'essay.pdf', fileSize: 2048, mimeType: 'application/pdf' },
  feedback: [],
  ...overrides,
});

const target = {
  objectKey: 'courses/course-1/submissions/student-1/up-1/essay.pdf',
  uploadUrl: 'https://upload.test/put',
  headers: { 'Content-Type': 'application/pdf' },
};

const render = ({
  item = assignment(),
  done = false,
  readOnly = false,
  handlers = {},
  upload = vi.fn(async () => {}),
}: {
  item?: ReturnType<typeof assignment>;
  done?: boolean;
  readOnly?: boolean;
  handlers?: Record<string, Handler>;
  upload?: (...args: any[]) => Promise<void>;
} = {}) =>
  renderWithCoreApi(
    <AssignmentItem
      item={item}
      done={done}
      readOnly={readOnly}
      upload={upload as never}
    />,
    {
      handlers: {
        'assignment.uploadUrl': () => target,
        'assignment.submit': () => submission(),
        'assignment.mySubmission': () => null,
        'course.myItemCompletions': () => ({ items: [] }),
        'course.myLessonProgress': () => ({ lessons: [] }),
        'course.myEnrolment': () => ({}),
        ...handlers,
      },
    },
  );

const pdf = (name = 'essay.pdf', bytes = 2048) =>
  new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });

const choose = async (user: ReturnType<typeof render>['user'], file: File) =>
  user.upload(await screen.findByLabelText('Choose file'), file);

const submitButton = () => screen.getByRole('button', { name: /^Submit/ });

describe('AssignmentItem', () => {
  it('shows the instructions, due date, points and limits', async () => {
    render({ item: assignment({ dueAt: '2099-01-01T00:00:00.000Z' }) });

    expect(await screen.findByText('Write 500 words')).toBeInTheDocument();
    expect(screen.getByText('Due')).toBeInTheDocument();
    expect(screen.getByText('Maximum points')).toBeInTheDocument();
    expect(screen.getByText('20')).toBeInTheDocument();
    expect(
      screen.getByText(/One file, up to 100 MB. Allowed: \.pdf, \.docx/),
    ).toBeInTheDocument();
  });

  it('offers an empty picker and an enabled Submit with no submission', async () => {
    render();

    expect(
      await screen.findByRole('button', { name: 'Choose file' }),
    ).toBeEnabled();
    expect(submitButton()).toBeEnabled();
  });

  it('shows the chosen file and enables Submit, and lets it be removed', async () => {
    const { user } = render();

    await choose(user, pdf('essay.pdf', 2048));

    expect(await screen.findByText(/essay\.pdf \(2 KB\)/)).toBeInTheDocument();
    expect(submitButton()).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Remove essay.pdf' }));
    expect(screen.queryByText(/essay\.pdf \(2 KB\)/)).not.toBeInTheDocument();
    expect(submitButton()).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Choose file' })).toHaveFocus();
  });

  it('says a file is needed when Submit is pressed with none, and focuses Choose file', async () => {
    const { user, calls } = render();
    await screen.findByRole('button', { name: 'Choose file' });

    await user.click(submitButton());

    const picker = screen.getByRole('button', { name: 'Choose file' });
    const message = screen.getByText('Choose a file to submit');
    expect(message).toBeVisible();
    expect(picker).toHaveFocus();
    expect(picker).toHaveAttribute('aria-describedby', message.id);
    expect(picker).toHaveAttribute('aria-invalid', 'true');
    expect(calls.filter((c) => c.path === 'assignment.uploadUrl')).toEqual([]);

    await choose(user, pdf());
    await screen.findByText(/essay\.pdf/);
    expect(screen.queryByText('Choose a file to submit')).toBeNull();
  });

  it('replaces the chosen file when another is chosen', async () => {
    const { user } = render();

    await choose(user, pdf('first.pdf'));
    await choose(user, pdf('second.pdf'));

    expect(await screen.findByText(/second\.pdf/)).toBeInTheDocument();
    expect(screen.queryByText(/first\.pdf/)).not.toBeInTheDocument();
  });

  describe('refuses before anything is uploaded', () => {
    it('a file that is over 100 MB', async () => {
      const upload = vi.fn();
      const { user, calls } = render({ upload });
      const big = pdf('huge.pdf', 1);
      Object.defineProperty(big, 'size', { value: 100 * 1024 * 1024 + 1 });

      await choose(user, big);

      expect(await screen.findByText('huge.pdf is over 100 MB')).toBeVisible();
      expect(submitButton()).toBeEnabled();
      expect(upload).not.toHaveBeenCalled();
      expect(
        calls.filter(
          (c) =>
            c.path === 'assignment.uploadUrl' || c.path === 'assignment.submit',
        ),
      ).toEqual([]);
    });

    it('a file of a type that is not allowed', async () => {
      render();

      // The picker's own `accept` hides such files from most dialogs, but
      // nothing stops one being dropped or chosen with "All files".
      fireEvent.change(await screen.findByLabelText('Choose file'), {
        target: { files: [new File(['x'], 'run.exe')] },
      });

      expect(
        await screen.findByText("run.exe can't be attached (type)"),
      ).toBeVisible();
      expect(submitButton()).toBeEnabled();
    });
  });

  it('uploads with progress, then submits and confirms', async () => {
    let finishUpload: () => void = () => {};
    const upload = vi.fn(
      (_url: string, _headers: unknown, _file: File, onProgress) => {
        onProgress(40);
        return new Promise<void>((resolve) => {
          finishUpload = resolve;
        });
      },
    );
    const { user, calls } = render({ upload });
    await choose(user, pdf());

    await user.click(submitButton());

    expect(await screen.findByText('Uploading essay.pdf…')).toBeVisible();
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-label',
      'Uploading, 40%',
    );
    // Nothing can be changed while it uploads.
    expect(
      screen.getByRole('button', { name: 'Remove essay.pdf' }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Choose file' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(upload).toHaveBeenCalledWith(
      target.uploadUrl,
      target.headers,
      expect.any(File),
      expect.any(Function),
    );

    finishUpload();

    expect(await screen.findByText(/^Submitted/)).toBeVisible();
    expect(screen.getByText('Version 1')).toBeVisible();
    expect(screen.queryByText('Late')).not.toBeInTheDocument();
    expect(screen.getByText('essay.pdf')).toBeVisible();
    expect(calls.find((c) => c.path === 'assignment.uploadUrl')?.input).toEqual(
      {
        courseId: 'course-1',
        moduleId: 'module-1',
        lessonId: 'lesson-1',
        contentItemId: 'item-1',
        fileName: 'essay.pdf',
        fileSize: 2048,
      },
    );
    expect(calls.find((c) => c.path === 'assignment.submit')?.input).toEqual({
      courseId: 'course-1',
      moduleId: 'module-1',
      lessonId: 'lesson-1',
      contentItemId: 'item-1',
      objectKey: target.objectKey,
      fileName: 'essay.pdf',
    });
  });

  it('shows a busy Submit while the submission is recorded', async () => {
    let finish: (value: unknown) => void = () => {};
    const { user } = render({
      handlers: {
        'assignment.submit': () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      },
    });
    await choose(user, pdf());

    await user.click(submitButton());

    expect(await screen.findByText('Submitting your work…')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Submitting…' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    finish(submission());
    expect(await screen.findByText(/^Submitted/)).toBeVisible();
  });

  it('adds the Late notice when core-api says the work is late', async () => {
    const { user } = render({
      handlers: { 'assignment.submit': () => submission({ late: true }) },
    });
    await choose(user, pdf());

    await user.click(submitButton());

    expect(await screen.findByText('Late')).toBeVisible();
  });

  it('notes a past due date, accepting late work', async () => {
    render({ item: assignment({ dueAt: '2020-01-01T00:00:00.000Z' }) });

    expect(
      await screen.findByText(
        'This assignment is past due. Late work is accepted and marked late.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Choose file' })).toBeEnabled();
  });

  it('does not call a future due date past due', async () => {
    render({ item: assignment({ dueAt: '2099-01-01T00:00:00.000Z' }) });

    await screen.findByText('Write 500 words');
    expect(screen.queryByText(/past due/)).not.toBeInTheDocument();
  });

  it('says so on a conflict, keeping the file, and tries again', async () => {
    let attempts = 0;
    const { user } = render({
      handlers: {
        'assignment.submit': () => {
          if (attempts++ === 0) {
            throw new ApiError('CONFLICT', 'conflict');
          }
          return submission();
        },
      },
    });
    await choose(user, pdf());
    await user.click(submitButton());

    expect(
      await screen.findByText(
        'Your submission changed while you were sending it. Try again',
      ),
    ).toBeVisible();
    expect(screen.getByText(/essay\.pdf \(2 KB\)/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/^Submitted/)).toBeVisible();
  });

  it('says nothing was submitted when the upload fails', async () => {
    const upload = vi.fn(async () => {
      throw new Error('Failed to upload the file');
    });
    const { user, calls } = render({ upload });
    await choose(user, pdf());

    await user.click(submitButton());

    expect(
      await screen.findByText(
        'Something went wrong and your work was not submitted',
      ),
    ).toBeVisible();
    expect(calls.some((c) => c.path === 'assignment.submit')).toBe(false);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it('shows the server’s reason when it refuses', async () => {
    const { user } = render({
      handlers: {
        'assignment.submit': () => {
          throw new ApiError(
            'PRECONDITION_FAILED',
            "This submission has been returned and can't be changed",
          );
        },
      },
    });
    await choose(user, pdf());
    await user.click(submitButton());

    expect(
      await screen.findByText(
        "This submission has been returned and can't be changed",
      ),
    ).toBeVisible();
  });

  it('is unavailable when the assignment was hidden meanwhile', async () => {
    const { user, queryClient } = render({
      handlers: {
        'assignment.uploadUrl': () => {
          throw new ApiError('NOT_FOUND', 'This assignment is not available');
        },
      },
    });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await choose(user, pdf());
    await user.click(submitButton());

    expect(
      await screen.findByText('This assignment is no longer available.'),
    ).toBeVisible();
    // Submit is inert but keeps focus.
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry).toHaveFocus();
    // The curriculum is read again, so the page shows what's there now.
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: [
        ['course', 'view'],
        { input: { courseId: 'course-1' }, type: 'query' },
      ],
    });
  });

  it('offers no submit in an archived course', async () => {
    render({ readOnly: true });

    expect(await screen.findByText('This course is archived')).toBeVisible();
    expect(screen.queryByLabelText('Choose file')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Submit/ })).toBeNull();
    // The details are still there.
    expect(screen.getByText('Write 500 words')).toBeVisible();
  });

  it('says the work was submitted when the item is already done', async () => {
    render({ done: true });

    expect(
      await screen.findByText(
        "You've submitted your work for this assignment.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: /Submit/ })).toBeNull();
  });

  describe('resubmitting', () => {
    const current = (overrides: Record<string, unknown> = {}) =>
      submission({ version: 1, ...overrides });
    const resubmit = (user: ReturnType<typeof render>['user']) =>
      user.click(screen.getByRole('button', { name: 'Resubmit' }));

    it('shows the current file and a Resubmit button', async () => {
      render({
        done: true,
        handlers: { 'assignment.mySubmission': () => current() },
      });

      expect(await screen.findByText(/^Submitted/)).toBeVisible();
      expect(screen.getByText('essay.pdf')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Resubmit' })).toBeEnabled();
      expect(screen.queryByLabelText('Choose file')).not.toBeInTheDocument();
    });

    it('shows the current file beside the chosen replacement, and replaces it', async () => {
      let stored = current();
      const { user, calls } = render({
        done: true,
        handlers: {
          'assignment.mySubmission': () => stored,
          'assignment.submit': () => {
            stored = current({
              version: 2,
              file: {
                fileName: 'better.pdf',
                fileSize: 4096,
                mimeType: 'application/pdf',
              },
            });
            return stored;
          },
        },
      });
      await screen.findByText(/^Submitted/);
      await resubmit(user);

      expect(submitButton()).toBeEnabled();
      await choose(user, pdf('better.pdf', 4096));

      // The current file stays visible while the replacement is chosen.
      expect(screen.getByText('essay.pdf')).toBeVisible();
      expect(await screen.findByText(/better\.pdf \(4 KB\)/)).toBeVisible();
      expect(submitButton()).toBeEnabled();

      await user.click(submitButton());

      expect(await screen.findByText('Version 2')).toBeVisible();
      expect(screen.queryByText('essay.pdf')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Resubmit' })).toBeVisible();
      expect(calls.filter((c) => c.path === 'assignment.submit')).toHaveLength(
        1,
      );
    });

    it('keeps the chosen file across a conflict, and tries again', async () => {
      let attempts = 0;
      const { user } = render({
        done: true,
        handlers: {
          'assignment.mySubmission': () => current(),
          'assignment.submit': () => {
            if (attempts++ === 0) {
              throw new ApiError('CONFLICT', 'conflict');
            }
            return current({ version: 2 });
          },
        },
      });
      await screen.findByText(/^Submitted/);
      await resubmit(user);
      await choose(user, pdf('better.pdf'));
      await user.click(submitButton());

      expect(
        await screen.findByText(
          'Your submission changed while you were sending it. Try again',
        ),
      ).toBeVisible();
      expect(screen.getByText(/better\.pdf \(2 KB\)/)).toBeVisible();

      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('Version 2')).toBeVisible();
    });

    it('is locked once returned: details stay, no Resubmit', async () => {
      render({
        done: true,
        handlers: {
          'assignment.mySubmission': () => current({ status: 'returned' }),
        },
      });

      expect(
        await screen.findByText(
          "This submission has been returned and can't be changed",
        ),
      ).toBeVisible();
      expect(screen.getByText('essay.pdf')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Resubmit' })).toBeNull();
      expect(screen.queryByLabelText('Choose file')).not.toBeInTheDocument();
    });

    it('offers no Resubmit in an archived course', async () => {
      render({
        done: true,
        readOnly: true,
        handlers: { 'assignment.mySubmission': () => current() },
      });

      expect(await screen.findByText('This course is archived')).toBeVisible();
      expect(await screen.findByText('essay.pdf')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Resubmit' })).toBeNull();
    });

    describe('after a failed request', () => {
      const failing = () => {
        throw new ApiError('INTERNAL_SERVER_ERROR', 'boom');
      };

      it('shows Submitted when a higher version is now stored', async () => {
        let stored = current();
        const { user } = render({
          done: true,
          handlers: {
            'assignment.mySubmission': () => stored,
            'assignment.submit': () => {
              stored = current({ version: 2 });
              return failing();
            },
          },
        });
        await screen.findByText(/^Submitted/);
        await resubmit(user);
        await choose(user, pdf('better.pdf'));
        await user.click(submitButton());

        expect(await screen.findByText('Version 2')).toBeVisible();
        expect(
          screen.queryByText(
            'Something went wrong and your work was not submitted',
          ),
        ).not.toBeInTheDocument();
      });

      it('shows Submitted when a first submission did go through', async () => {
        let stored: unknown = null;
        const { user } = render({
          handlers: {
            'assignment.mySubmission': () => stored,
            'assignment.submit': () => {
              stored = current();
              return failing();
            },
          },
        });
        await choose(user, pdf());
        await user.click(submitButton());

        expect(await screen.findByText('Version 1')).toBeVisible();
      });

      it('says the work was not submitted, and the earlier one is unchanged', async () => {
        const { user, calls } = render({
          done: true,
          handlers: {
            'assignment.mySubmission': () => current(),
            'assignment.submit': failing,
          },
        });
        await screen.findByText(/^Submitted/);
        await resubmit(user);
        await choose(user, pdf('better.pdf'));
        const reads = () =>
          calls.filter((c) => c.path === 'assignment.mySubmission').length;
        const before = reads();
        await user.click(submitButton());

        expect(
          await screen.findByText(
            /Something went wrong and your work was not submitted/,
          ),
        ).toBeVisible();
        expect(
          screen.getByText(/Your earlier submission is unchanged/),
        ).toBeVisible();
        expect(reads()).toBeGreaterThan(before);
        expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
      });

      it('says only that nothing was submitted when there was no earlier one', async () => {
        const { user } = render({
          handlers: { 'assignment.submit': failing },
        });
        await choose(user, pdf());
        await user.click(submitButton());

        expect(
          await screen.findByText(
            'Something went wrong and your work was not submitted',
          ),
        ).toBeVisible();
        expect(
          screen.queryByText(/Your earlier submission is unchanged/),
        ).not.toBeInTheDocument();
      });
    });
  });

  describe('downloading the submission', () => {
    const stored = () => submission({ version: 2, late: true });

    it('shows the details and downloads through a fresh link', async () => {
      const link = vi.fn(() => ({ url: 'https://cdn.test/essay.pdf' }));
      const hrefs: string[] = [];
      const location = window.location;
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: {
          ...location,
          set href(value: string) {
            hrefs.push(value);
          },
        },
      });
      try {
        const { user } = render({
          done: true,
          handlers: {
            'assignment.mySubmission': () => stored(),
            'assignment.submissionFileUrl': link,
          },
        });

        expect(await screen.findByText('essay.pdf')).toBeVisible();
        expect(screen.getByText('Version 2')).toBeVisible();
        expect(screen.getByText('Late')).toBeVisible();
        await user.click(screen.getByRole('button', { name: 'Download' }));

        await vi.waitFor(() =>
          expect(hrefs).toEqual(['https://cdn.test/essay.pdf']),
        );
        expect(link).toHaveBeenCalledTimes(1);
      } finally {
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: location,
        });
      }
    });

    it('keeps focus on Download while the link is prepared', async () => {
      const hrefs: string[] = [];
      const location = window.location;
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: {
          ...location,
          set href(value: string) {
            hrefs.push(value);
          },
        },
      });
      try {
        const { user } = render({
          done: true,
          handlers: {
            'assignment.mySubmission': () => stored(),
            'assignment.submissionFileUrl': () => ({ url: 'https://x.test/a' }),
          },
        });
        const button = await screen.findByRole('button', { name: 'Download' });
        button.focus();
        await user.keyboard('{Enter}');

        await vi.waitFor(() => expect(hrefs).toHaveLength(1));
        expect(screen.getByRole('button', { name: 'Download' })).toHaveFocus();
      } finally {
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: location,
        });
      }
    });

    it('says so when the submission is not available', async () => {
      const { user } = render({
        done: true,
        handlers: {
          'assignment.mySubmission': () => stored(),
          'assignment.submissionFileUrl': () => {
            throw new ApiError('NOT_FOUND', 'There is no submission');
          },
        },
      });

      await user.click(await screen.findByRole('button', { name: 'Download' }));

      expect(
        await screen.findByText('This submission is not available'),
      ).toBeVisible();
    });

    it('can still be downloaded in an archived course', async () => {
      render({
        done: true,
        readOnly: true,
        handlers: { 'assignment.mySubmission': () => stored() },
      });

      expect(await screen.findByText('This course is archived')).toBeVisible();
      expect(
        await screen.findByRole('button', { name: 'Download' }),
      ).toBeEnabled();
    });

    it('can still be downloaded once returned', async () => {
      render({
        done: true,
        handlers: {
          'assignment.mySubmission': () => submission({ status: 'returned' }),
        },
      });

      expect(
        await screen.findByRole('button', { name: 'Download' }),
      ).toBeEnabled();
    });
  });

  describe('instructor feedback', () => {
    const returnedRound = {
      kind: 'returned',
      feedback: doc('Well argued'),
      points: 17,
      pointsOutOf: 20,
      version: 1,
      givenAt: '2026-11-15T09:00:00.000Z',
    };
    const grade = {
      points: 17,
      pointsOutOf: 20,
      returnedAt: '2026-11-15T09:00:00.000Z',
      gradedAt: '2026-11-15T09:00:00.000Z',
    };
    const returned = (overrides: Record<string, unknown> = {}) =>
      submission({
        status: 'returned',
        grade,
        feedback: [returnedRound],
        ...overrides,
      });

    it('shows no feedback while the work is only submitted', async () => {
      render({
        done: true,
        handlers: { 'assignment.mySubmission': () => submission() },
      });

      expect(await screen.findByText(/^Submitted/)).toBeVisible();
      expect(screen.queryByText('Returned')).not.toBeInTheDocument();
      expect(screen.queryByText(/Earlier feedback/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Resubmit' })).toBeEnabled();
    });

    it('shows a returned submission with its points, feedback and date, and no form', async () => {
      render({
        done: true,
        handlers: { 'assignment.mySubmission': () => returned() },
      });

      expect(await screen.findByText('Returned')).toBeVisible();
      expect(screen.getByText('17 / 20')).toBeVisible();
      expect(screen.getByText('Well argued')).toBeVisible();
      expect(
        screen.getByText(
          `Returned ${new Date(grade.returnedAt).toLocaleString()}`,
        ),
      ).toBeVisible();
      expect(screen.getByText('essay.pdf')).toBeVisible();
      expect(screen.queryByText(/updated/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Resubmit' }),
      ).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Choose file')).not.toBeInTheDocument();
    });

    it('shows the amended points and when the grade was updated', async () => {
      const amendedAt = '2026-11-20T12:00:00.000Z';
      render({
        done: true,
        handlers: {
          'assignment.mySubmission': () =>
            returned({
              grade: { ...grade, points: 19, gradedAt: amendedAt },
              feedback: [
                {
                  kind: 'amended',
                  feedback: doc('Regraded'),
                  points: 19,
                  pointsOutOf: 20,
                  version: 1,
                  givenAt: amendedAt,
                },
                returnedRound,
              ],
            }),
        },
      });

      expect(await screen.findByText('19 / 20')).toBeVisible();
      expect(screen.getByText('Regraded')).toBeVisible();
      expect(
        screen.getByText(`updated ${new Date(amendedAt).toLocaleString()}`),
      ).toBeVisible();
      // The first return is an earlier round, collapsed.
      expect(screen.queryByText('Well argued')).not.toBeInTheDocument();
      await userEvent.click(
        screen.getByRole('button', { name: /Earlier feedback/ }),
      );
      expect(screen.getByText('Well argued')).toBeVisible();
    });

    it('asks for a resubmission with the request and an open form', async () => {
      render({
        done: true,
        handlers: {
          'assignment.mySubmission': () =>
            submission({
              status: 'resubmission_requested',
              feedback: [
                {
                  kind: 'resubmission_requested',
                  feedback: doc('Cite your sources'),
                  version: 1,
                  givenAt: '2026-11-15T09:00:00.000Z',
                },
              ],
            }),
        },
      });

      expect(
        await screen.findByText('Your instructor asked you to resubmit'),
      ).toBeVisible();
      expect(screen.getByText('Cite your sources')).toBeVisible();
      expect(screen.getByText('essay.pdf')).toBeVisible();
      expect(await screen.findByLabelText('Choose file')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Resubmit' }),
      ).not.toBeInTheDocument();
      expect(submitButton()).toBeEnabled();
    });

    it('keeps the request under Earlier feedback once the student resubmits', async () => {
      render({
        done: true,
        handlers: {
          'assignment.mySubmission': () =>
            submission({
              version: 2,
              feedback: [
                {
                  kind: 'resubmission_requested',
                  feedback: doc('Cite your sources'),
                  version: 1,
                  givenAt: '2026-11-15T09:00:00.000Z',
                },
              ],
            }),
        },
      });

      expect(await screen.findByText(/^Submitted/)).toBeVisible();
      expect(
        screen.queryByText('Your instructor asked you to resubmit'),
      ).not.toBeInTheDocument();
      expect(screen.queryByText('Cite your sources')).not.toBeInTheDocument();
      await userEvent.click(
        screen.getByRole('button', { name: /Earlier feedback/ }),
      );
      expect(screen.getByText('Cite your sources')).toBeVisible();
    });

    it('lists earlier rounds collapsed, newest first', async () => {
      render({
        done: true,
        handlers: {
          'assignment.mySubmission': () =>
            submission({
              version: 2,
              feedback: [
                {
                  kind: 'resubmission_requested',
                  feedback: doc('Second request'),
                  version: 2,
                  givenAt: '2026-11-17T09:00:00.000Z',
                },
                {
                  kind: 'resubmission_requested',
                  feedback: doc('First request'),
                  version: 1,
                  givenAt: '2026-11-15T09:00:00.000Z',
                },
              ],
              status: 'resubmission_requested',
            }),
        },
      });

      expect(await screen.findByText('Second request')).toBeVisible();
      expect(screen.queryByText('First request')).not.toBeInTheDocument();
      await userEvent.click(
        screen.getByRole('button', { name: /Earlier feedback/ }),
      );
      expect(screen.getByText('First request')).toBeVisible();
    });
  });
});
