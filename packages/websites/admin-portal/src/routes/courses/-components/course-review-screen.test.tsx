/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { RouterProvider } from '@tanstack/react-router';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ApiError,
  type Handler,
  renderWithAdminApi,
} from '../../../test/render-with-admin-api';
import { routerFor } from '../../../test/router-for';
import { courseSearch } from '../../-search';
import { CourseReviewScreen } from './course-review-screen';

const ID = '3f2b8c1e-5a47-4d0e-9b61-0c2d7e9a1f34';

const course = {
  courseId: ID,
  title: 'Physics',
  state: 'in_review',
  takenDown: false,
  instructorNames: ['Ada L.'],
  priceAmount: 1999,
  currency: 'USD',
  submittedAt: '2026-11-20T10:00:00.000Z',
  updatedAt: '2026-11-21T10:00:00.000Z',
  description: 'Motion and forces.',
  moduleCount: 2,
  lessonCount: 5,
  itemCount: 9,
  wasPublished: true,
  teachesCourse: false,
  history: [
    {
      eventId: 'e1',
      type: 'submitted',
      occurredAt: '2026-11-20T10:00:00.000Z',
      actorName: 'Ada L.',
      actorRole: 'instructor',
    },
  ],
};

const render = async (
  handlers: Record<string, Handler> = {},
  entry = `/courses/${ID}`,
) => {
  const router = routerFor(
    '/courses/$courseId',
    { component: CourseReviewScreen, validateSearch: courseSearch },
    entry,
  );
  await router.load();
  return renderWithAdminApi(<RouterProvider router={router} />, {
    handlers: { 'course.get': () => course, ...handlers },
    runtimeConfig: { portals: { StudentPortal: 'https://learn.example.com' } },
  });
};

describe('the course review screen', () => {
  it('goes back to the list the admin came from', async () => {
    await render({}, `/courses/${ID}?state=published&title=a`);

    const back = await screen.findByRole('link', { name: 'Back to courses' });
    expect(back).toHaveAttribute('href', '/courses?state=published&title=a');
  });

  it('goes back to the queue when opened directly', async () => {
    await render();

    const back = await screen.findByRole('link', { name: 'Back to courses' });
    expect(back).toHaveAttribute('href', '/courses?state=in_review');
  });

  it.each(['NOT_FOUND', 'BAD_REQUEST'] as const)(
    'says no course has the ID on %s, with no retry and a way back',
    async (code) => {
      await render({
        'course.get': () => {
          throw new ApiError(code, 'nope');
        },
      });

      const header = await screen.findByText('No course has this ID');
      expect(header.closest('[role="status"]')).not.toBeNull();
      expect(
        screen.queryByRole('button', { name: 'Try again' }),
      ).not.toBeInTheDocument();
      expect(
        screen.getAllByRole('link', { name: 'Back to courses' }),
      ).not.toHaveLength(0);
    },
  );

  it('offers a retry when the course fails to load for another reason', async () => {
    let fail = true;
    const rendered = await render({
      'course.get': () => {
        if (fail) {
          throw new ApiError('INTERNAL_SERVER_ERROR', 'Boom');
        }
        return course;
      },
    });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't load the course");
    fail = false;
    await rendered.user.click(
      screen.getByRole('button', { name: 'Try again' }),
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Physics' }),
    ).toBeInTheDocument();
  });

  it('shows the summary, the history and a link to open it as a learner', async () => {
    await render();

    expect(
      // The file's first render is cold, and can pass findBy's 1s on a busy CI runner.
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Physics' },
        { timeout: 5_000 },
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Motion and forces.')).toBeInTheDocument();
    expect(screen.getByText('Ada L.', { selector: 'dd' })).toBeInTheDocument();
    expect(screen.getByText('$19.99')).toBeInTheDocument();
    expect(screen.getByText(/9 items/)).toBeInTheDocument();
    const history = screen.getByRole('list', { name: 'History' });
    expect(within(history).getByText(/Submitted/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Open as a learner/ });
    expect(link).toHaveAttribute(
      'href',
      `https://learn.example.com/signin?redirect=%2Flearn%2F${ID}`,
    );
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('says "1 module, 1 lesson, 1 item" for a course with one of each', async () => {
    await render({
      'course.get': () => ({
        ...course,
        moduleCount: 1,
        lessonCount: 1,
        itemCount: 1,
      }),
    });

    expect(
      await screen.findByText('1 module, 1 lesson, 1 item'),
    ).toBeInTheDocument();
  });

  it('marks a course changed after its submission', async () => {
    await render({
      'course.get': () => ({ ...course, changedAfterSubmission: true }),
    });

    expect(
      await screen.findByText('Changed after submission'),
    ).toBeInTheDocument();
  });

  it('approves after a confirmation', async () => {
    const rendered = await render({
      'course.approve': () => ({ ...course, state: 'published' }),
    });

    await rendered.user.click(
      await screen.findByRole('button', { name: 'Approve' }),
    );
    const dialog = await screen.findByRole('dialog');
    await rendered.user.click(
      within(dialog).getByRole('button', { name: 'Approve course' }),
    );

    expect(await screen.findByText('Course approved.')).toBeInTheDocument();
    expect(
      rendered.calls.find((c) => c.path === 'course.approve')?.input,
    ).toEqual({ courseId: ID, reviewedUpTo: course.updatedAt });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('shows a conflict in the dialog and refreshes the course', async () => {
    let gets = 0;
    const rendered = await render({
      'course.get': () => {
        gets += 1;
        return gets === 1 ? course : { ...course, state: 'draft' };
      },
      'course.approve': () => {
        throw new ApiError(
          'CONFLICT',
          'The course is no longer waiting for review',
        );
      },
    });

    await rendered.user.click(
      await screen.findByRole('button', { name: 'Approve' }),
    );
    const dialog = await screen.findByRole('dialog');
    await rendered.user.click(
      within(dialog).getByRole('button', { name: 'Approve course' }),
    );

    expect(
      await within(dialog).findByText(
        'The course is no longer waiting for review',
      ),
    ).toBeInTheDocument();
    expect(gets).toBe(2);
  });

  it('replaces the actions when the administrator teaches the course', async () => {
    await render({ 'course.get': () => ({ ...course, teachesCourse: true }) });

    expect(
      await screen.findByText(
        'You teach this course, so another administrator must review it.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it.each(['Cancel', 'Escape'])(
    'returns focus to Approve when %s closes the dialog',
    async (how) => {
      const rendered = await render();
      const approve = await screen.findByRole('button', { name: 'Approve' });

      await rendered.user.click(approve);
      const dialog = await screen.findByRole('dialog');
      if (how === 'Cancel') {
        await rendered.user.click(
          within(dialog).getByRole('button', { name: 'Cancel' }),
        );
      } else {
        await rendered.user.keyboard('{Escape}');
      }

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await waitFor(() => expect(approve).toHaveFocus());
    },
  );

  it('offers no approval for a course that is not waiting', async () => {
    await render({
      'course.get': () => ({ ...course, state: 'published' }),
    });

    await screen.findByRole('heading', { level: 1, name: 'Physics' });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('links a published course to its reviews, and a course waiting for review not', async () => {
    const published = await render({
      'course.get': () => ({ ...course, state: 'published' }),
    });
    expect(
      await screen.findByRole('link', { name: 'Reviews of this course' }),
    ).toHaveAttribute('href', expect.stringContaining('/reviews?course='));
    published.unmount();

    await render();
    await screen.findByRole('heading', { level: 1, name: 'Physics' });
    expect(
      screen.queryByRole('link', { name: 'Reviews of this course' }),
    ).toBeNull();
  });

  it('keeps the reviews link and the learner link apart, as items of one list', async () => {
    await render({
      'course.get': () => ({ ...course, state: 'published' }),
    });

    const links = await screen.findByRole('list', { name: 'Course links' });
    expect(
      within(links)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Reviews of this course', 'Open as a learner (new tab)']);
  });

  describe('Request changes', () => {
    const open = async (rendered: Awaited<ReturnType<typeof render>>) => {
      await rendered.user.click(
        await screen.findByRole('button', { name: 'Request changes' }),
      );
      return screen.findByRole('dialog');
    };

    it('sends the trimmed feedback and shows the course as sent back', async () => {
      const rendered = await render({
        'course.requestChanges': () => ({ ...course, state: 'draft' }),
      });
      const dialog = await open(rendered);

      await rendered.user.type(
        within(dialog).getByLabelText('Feedback'),
        '  Add a lesson.  ',
      );
      await rendered.user.click(
        within(dialog).getByRole('button', { name: 'Send feedback' }),
      );

      expect(await screen.findByText('Changes requested.')).toBeInTheDocument();
      expect(
        rendered.calls.find((c) => c.path === 'course.requestChanges')?.input,
      ).toEqual({ courseId: ID, feedback: 'Add a lesson.' });
      expect(
        screen.queryByRole('button', { name: 'Request changes' }),
      ).toBeNull();
    });

    it('focuses the field with its error when submitted empty, and sends nothing', async () => {
      const rendered = await render();
      const dialog = await open(rendered);

      await rendered.user.click(
        within(dialog).getByRole('button', { name: 'Send feedback' }),
      );

      const field = within(dialog).getByLabelText('Feedback');
      expect(field).toHaveFocus();
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field).toHaveAccessibleDescription(
        /Say what the instructors need to change/,
      );
      expect(rendered.calls.map((c) => c.path)).not.toContain(
        'course.requestChanges',
      );
    });

    it('counts the characters and ties the count to the field', async () => {
      const rendered = await render();
      const dialog = await open(rendered);
      const field = within(dialog).getByLabelText('Feedback');

      await rendered.user.type(field, 'Hello');

      expect(field).toHaveAccessibleDescription('5 / 5,000 characters');
    });

    it('caps the field height so Send stays on screen with long feedback', async () => {
      const rendered = await render();
      const dialog = await open(rendered);

      expect(within(dialog).getByLabelText('Feedback')).toHaveClass(
        'max-h-[40svh]',
        'overflow-y-auto',
      );
    });

    it('refuses feedback over 5,000 characters', async () => {
      const rendered = await render();
      const dialog = await open(rendered);
      const field = within(dialog).getByLabelText('Feedback');

      await rendered.user.click(field);
      await rendered.user.paste('x'.repeat(5001));
      await rendered.user.click(
        within(dialog).getByRole('button', { name: 'Send feedback' }),
      );

      expect(field).toHaveFocus();
      expect(field).toHaveAccessibleDescription(
        /Keep the feedback to 5,000 characters or fewer/,
      );
    });

    it('asks before Escape discards typed text, and keeps it on Keep editing', async () => {
      const rendered = await render();
      const dialog = await open(rendered);
      await rendered.user.type(
        within(dialog).getByLabelText('Feedback'),
        'Half written',
      );

      await rendered.user.keyboard('{Escape}');

      const ask = await screen.findByRole('alertdialog');
      expect(ask).toHaveTextContent('Discard unsaved changes?');
      await rendered.user.click(
        within(ask).getByRole('button', { name: 'Keep editing' }),
      );
      expect(
        within(screen.getByRole('dialog')).getByLabelText('Feedback'),
      ).toHaveValue('Half written');
    });

    it('closes without asking when nothing was typed, returning focus to the button', async () => {
      const rendered = await render();
      const trigger = await screen.findByRole('button', {
        name: 'Request changes',
      });
      await rendered.user.click(trigger);
      await screen.findByRole('dialog');

      await rendered.user.keyboard('{Escape}');

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.queryByRole('alertdialog')).toBeNull();
      await waitFor(() => expect(trigger).toHaveFocus());
    });

    it('shows a CONFLICT in the dialog, keeps the text and refreshes the course', async () => {
      let gets = 0;
      const rendered = await render({
        'course.get': () => {
          gets += 1;
          return gets === 1 ? course : { ...course, state: 'draft' };
        },
        'course.requestChanges': () => {
          throw new ApiError(
            'CONFLICT',
            'The course is no longer waiting for review',
          );
        },
      });
      const dialog = await open(rendered);
      await rendered.user.type(
        within(dialog).getByLabelText('Feedback'),
        'Fix',
      );

      await rendered.user.click(
        within(dialog).getByRole('button', { name: 'Send feedback' }),
      );

      expect(
        await within(dialog).findByText(
          'The course is no longer waiting for review',
        ),
      ).toBeInTheDocument();
      expect(within(dialog).getByLabelText('Feedback')).toHaveValue('Fix');
      expect(gets).toBe(2);
    });

    it('is not offered to an administrator who teaches the course', async () => {
      await render({
        'course.get': () => ({ ...course, teachesCourse: true }),
      });

      await screen.findByRole('heading', { level: 1, name: 'Physics' });
      expect(
        screen.queryByRole('button', { name: 'Request changes' }),
      ).toBeNull();
    });
  });

  describe('Take down', () => {
    const published = { ...course, state: 'published' };
    const open = async (rendered: Awaited<ReturnType<typeof render>>) => {
      await rendered.user.click(
        await screen.findByRole('button', { name: 'Take down' }),
      );
      return screen.findByRole('dialog');
    };

    it('says what happens, then takes the course down with the trimmed reason', async () => {
      const rendered = await render({
        'course.get': () => published,
        'course.takeDown': () => ({ ...published, state: 'taken_down' }),
      });
      const dialog = await open(rendered);
      expect(dialog).toHaveTextContent(/archived/);

      await rendered.user.type(
        within(dialog).getByLabelText('Reason'),
        '  Copied content.  ',
      );
      await rendered.user.click(
        within(dialog).getByRole('button', { name: 'Take down course' }),
      );

      expect(await screen.findByText('Course taken down.')).toBeInTheDocument();
      expect(
        rendered.calls.find((c) => c.path === 'course.takeDown')?.input,
      ).toEqual({ courseId: ID, reason: 'Copied content.' });
    });

    it('requires a reason, focusing the field, and sends nothing', async () => {
      const rendered = await render({ 'course.get': () => published });
      const dialog = await open(rendered);

      await rendered.user.click(
        within(dialog).getByRole('button', { name: 'Take down course' }),
      );

      const field = within(dialog).getByLabelText('Reason');
      expect(field).toHaveFocus();
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(rendered.calls.map((c) => c.path)).not.toContain(
        'course.takeDown',
      );
    });

    it('counts the characters and asks before Escape discards the text', async () => {
      const rendered = await render({ 'course.get': () => published });
      const dialog = await open(rendered);
      const field = within(dialog).getByLabelText('Reason');
      await rendered.user.type(field, 'Hello');
      expect(field).toHaveAccessibleDescription('5 / 5,000 characters');

      await rendered.user.keyboard('{Escape}');

      expect(await screen.findByRole('alertdialog')).toHaveTextContent(
        'Discard unsaved changes?',
      );
    });

    it('shows a refusal in the dialog and keeps the text', async () => {
      const rendered = await render({
        'course.get': () => ({ ...published, state: 'archived' }),
        'course.takeDown': () => {
          throw new ApiError(
            'PRECONDITION_FAILED',
            'Only a course that was published can be taken down',
          );
        },
      });
      const dialog = await open(rendered);
      await rendered.user.type(within(dialog).getByLabelText('Reason'), 'Bad');

      await rendered.user.click(
        within(dialog).getByRole('button', { name: 'Take down course' }),
      );

      expect(
        await within(dialog).findByText(
          'Only a course that was published can be taken down',
        ),
      ).toBeInTheDocument();
      expect(within(dialog).getByLabelText('Reason')).toHaveValue('Bad');
    });

    it('is not offered for an archived course that was never published', async () => {
      await render({
        'course.get': () => ({
          ...course,
          state: 'archived',
          wasPublished: false,
        }),
      });
      expect(
        await screen.findByText(
          "This course was never published, so there's nothing to take down.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Take down' })).toBeNull();
    });

    it('is offered for an archived course that was published once', async () => {
      await render({
        'course.get': () => ({ ...course, state: 'archived' }),
      });
      expect(
        await screen.findByRole('button', { name: 'Take down' }),
      ).toBeInTheDocument();
    });

    it('is not offered for a draft, or to an administrator who teaches the course', async () => {
      await render({ 'course.get': () => ({ ...course, state: 'draft' }) });
      await screen.findByRole('heading', { level: 1, name: 'Physics' });
      expect(screen.queryByRole('button', { name: 'Take down' })).toBeNull();
    });

    it('is not offered to an administrator who teaches the course', async () => {
      await render({
        'course.get': () => ({ ...published, teachesCourse: true }),
      });
      await screen.findByRole('heading', { level: 1, name: 'Physics' });
      expect(screen.queryByRole('button', { name: 'Take down' })).toBeNull();
    });
  });

  describe('Restore', () => {
    const down = {
      ...course,
      state: 'taken_down',
      takenDown: true,
      takedown: {
        at: '2026-11-22T10:00:00.000Z',
        byName: 'Ada Admin',
        reason: 'Copied content',
      },
    };

    it('shows the reason and restores after a confirmation', async () => {
      const rendered = await render({
        'course.get': () => down,
        'course.restore': () => ({ ...down, state: 'published' }),
      });
      expect(await screen.findByText(/Copied content/)).toBeInTheDocument();

      await rendered.user.click(
        await screen.findByRole('button', { name: 'Restore' }),
      );
      const dialog = await screen.findByRole('dialog');
      await rendered.user.click(
        within(dialog).getByRole('button', { name: 'Restore course' }),
      );

      expect(await screen.findByText('Course restored.')).toBeInTheDocument();
      expect(
        rendered.calls.find((c) => c.path === 'course.restore')?.input,
      ).toEqual({ courseId: ID });
    });

    it('is offered to a resubmitted course beside Approve', async () => {
      await render({
        'course.get': () => ({ ...down, state: 'in_review' }),
      });

      expect(
        await screen.findByRole('button', { name: 'Restore' }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Approve' }),
      ).toBeInTheDocument();
    });

    it('shows a refusal in the dialog', async () => {
      const rendered = await render({
        'course.get': () => down,
        'course.restore': () => {
          throw new ApiError(
            'PRECONDITION_FAILED',
            'Add at least one visible content item before publishing the course',
          );
        },
      });
      await rendered.user.click(
        await screen.findByRole('button', { name: 'Restore' }),
      );
      const dialog = await screen.findByRole('dialog');
      await rendered.user.click(
        within(dialog).getByRole('button', { name: 'Restore course' }),
      );

      expect(
        await within(dialog).findByText(/Add at least one visible content/),
      ).toBeInTheDocument();
    });

    it('is not offered for a published course', async () => {
      await render({ 'course.get': () => ({ ...course, state: 'published' }) });
      await screen.findByRole('heading', { level: 1, name: 'Physics' });
      expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
    });
  });
});
