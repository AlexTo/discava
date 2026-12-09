/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  renderWithCoreApi,
} from '../../../../test/render-with-core-api';
import { FreePreviewPage } from './free-preview-page';

// There's no route tree in these renders; navigation is a spy.
const navigate = vi.fn();
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { mockRouter } = await import('@discava/common-web-utils/testing');
  return mockRouter(importOriginal, { useNavigate: () => navigate });
});

afterEach(() => navigate.mockReset());

vi.mock('@discava/common-shadcn/components/hls-video', () => ({
  HlsVideo: () => <div data-testid="player" />,
}));

const outline = (freePreview: boolean, extraLessons: unknown[] = []) => ({
  courseId: 'c1',
  title: 'Linear Algebra',
  status: 'published',
  priceAmount: 0,
  priceCurrency: 'USD',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
  modules: [
    {
      moduleId: 'm1',
      title: 'Ax = b',
      lessons: [
        { lessonId: 'l1', title: 'Welcome', freePreview },
        ...extraLessons,
      ],
    },
  ],
});

const previewLesson = (items: unknown[]) => ({
  course: { courseId: 'c1', title: 'Linear Algebra' },
  lesson: {
    lessonId: 'l1',
    moduleId: 'm1',
    title: 'Welcome',
    description: 'Start here.',
  },
  items,
});

const items = [
  {
    type: 'text',
    contentItemId: 'i1',
    title: 'Reading',
    body: JSON.stringify({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Some words' }] },
      ],
    }),
  },
  { type: 'video', contentItemId: 'i2', title: 'Intro', playable: true },
  {
    type: 'quiz',
    contentItemId: 'i3',
    title: 'Check',
    questionCount: 2,
  },
];

const renderPage = (
  handlers: Record<string, () => unknown>,
  { signedIn = false, lessonId = 'l1' } = {},
) =>
  renderWithCoreApi(<FreePreviewPage courseId="c1" lessonId={lessonId} />, {
    signedIn,
    handlers,
  });

const paths = (calls: { path: string }[]) => calls.map((c) => c.path);

describe('FreePreviewPage', () => {
  it('shows an open preview: the course, the lesson and its items', async () => {
    const { calls } = renderPage({
      'course.publicView': () => outline(true),
      'freePreview.lesson': () => previewLesson(items),
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Welcome' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Start here.')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Linear Algebra' }),
    ).toHaveAttribute('href', '/learn/c1');
    expect(screen.getByText('Free preview')).toBeInTheDocument();
    expect(screen.getByText('Some words')).toBeInTheDocument();
    expect(screen.getByText('Intro')).toBeInTheDocument();
    expect(screen.getByText('2 questions')).toBeInTheDocument();
    expect(screen.queryByText('Mark as done')).toBeNull();
    expect(screen.queryByText(/% complete/i)).toBeNull();
    expect(screen.queryByText(/discussion/i)).toBeNull();
    expect(calls.find((c) => c.path === 'freePreview.lesson')?.input).toEqual({
      courseId: 'c1',
      moduleId: 'm1',
      lessonId: 'l1',
    });
  });

  it('says the preview is gone, with no link, when the course is not found', async () => {
    renderPage({
      'course.publicView': () => {
        throw new ApiError('NOT_FOUND', 'Not found');
      },
    });

    expect(
      await screen.findByText('This preview is no longer available.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it.each([
    ['is missing from the outline', 'other', true],
    ['is not marked', 'l1', false],
  ])(
    'says the preview is gone, without asking for it, when the lesson %s',
    async (_name, lessonId, marked) => {
      const { calls } = renderPage(
        { 'course.publicView': () => outline(marked) },
        { lessonId },
      );

      expect(
        await screen.findByText('This preview is no longer available.'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'View the course' }),
      ).toHaveAttribute('href', '/learn/c1');
      expect(paths(calls)).not.toContain('freePreview.lesson');
    },
  );

  it('says the preview is gone when the lesson is refused', async () => {
    renderPage({
      'course.publicView': () => outline(true),
      'freePreview.lesson': () => {
        throw new ApiError('NOT_FOUND', 'This preview is not available');
      },
    });

    expect(
      await screen.findByText('This preview is no longer available.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'View the course' }),
    ).toBeInTheDocument();
  });

  it('shows an error alert for any other failure', async () => {
    renderPage({
      'course.publicView': () => {
        throw new ApiError('INTERNAL_SERVER_ERROR', 'Boom');
      },
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't load this preview",
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it('says so when the lesson has no items', async () => {
    renderPage({
      'course.publicView': () => outline(true),
      'freePreview.lesson': () => previewLesson([]),
    });

    expect(
      await screen.findByText('This lesson has nothing to show yet.'),
    ).toBeInTheDocument();
  });

  it('reads nothing about the viewer, signed in or not', async () => {
    for (const signedIn of [false, true]) {
      const { calls, unmount } = renderPage(
        {
          'course.publicView': () => outline(true),
          'freePreview.lesson': () => previewLesson(items),
          'course.myEnrolment': () => null,
        },
        { signedIn },
      );
      await screen.findByRole('heading', { level: 1, name: 'Welcome' });
      expect(paths(calls)).not.toContain('course.view');
      if (!signedIn) {
        expect(paths(calls)).not.toContain('course.myEnrolment');
      }
      unmount();
    }
  });

  it('offers to enrol, with the price, and says progress is saved once enrolled', async () => {
    renderPage({
      'course.publicView': () => ({
        ...outline(true),
        priceAmount: 2500,
      }),
      'freePreview.lesson': () => previewLesson(items),
    });

    expect(
      await screen.findByRole('heading', { name: 'Like what you see?' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Your progress is saved once you enrol.'),
    ).toBeInTheDocument();
    expect(screen.getByText('$25.00')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign in to buy' }),
    ).toBeInTheDocument();
  });

  it('words the box for a student who has just enrolled', async () => {
    const { user } = renderPage(
      {
        'course.publicView': () => outline(true),
        'freePreview.lesson': () => previewLesson(items),
        'course.myEnrolment': () => null,
        'course.enrol': () => ({
          courseId: 'c1',
          userId: 's1',
          status: 'active',
          progressPercent: 0,
          createdAt: '2026-10-02T00:00:00.000Z',
          updatedAt: '2026-10-02T00:00:00.000Z',
        }),
      },
      { signedIn: true },
    );

    await user.click(await screen.findByRole('button', { name: 'Enrol now' }));
    // The open dialog hides the page behind it from the accessibility tree.
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');

    expect(
      await screen.findByRole('heading', { name: "You're enrolled" }),
    ).toBeInTheDocument();
    expect(screen.getByText('Your progress is now saved.')).toBeInTheDocument();
    expect(screen.queryByText('Like what you see?')).toBeNull();
    expect(
      screen.queryByText('Your progress is saved once you enrol.'),
    ).toBeNull();
  });

  it("lists the course's other free previews in order, and not this one", async () => {
    renderPage({
      'course.publicView': () =>
        outline(true, [
          { lessonId: 'l2', title: 'Second', freePreview: true },
          { lessonId: 'l3', title: 'Locked', freePreview: false },
          { lessonId: 'l4', title: 'Third', freePreview: true },
        ]),
      'freePreview.lesson': () => previewLesson(items),
    });

    await screen.findByRole('heading', { name: 'More free previews' });
    const links = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.includes('/preview/'));
    expect(links.map((link) => link.textContent)).toEqual(['Second', 'Third']);
    expect(links[0]).toHaveAttribute('href', '/learn/c1/preview/l2');
  });

  it('leaves out "More free previews" when there are no others', async () => {
    renderPage({
      'course.publicView': () => outline(true),
      'freePreview.lesson': () => previewLesson(items),
    });

    await screen.findByRole('heading', { level: 1, name: 'Welcome' });
    expect(screen.queryByText('More free previews')).toBeNull();
  });

  it.each(['active', 'completed'])(
    'sends a student with a %s enrolment to the lesson',
    async (status) => {
      renderPage(
        {
          'course.publicView': () => outline(true),
          'freePreview.lesson': () => previewLesson(items),
          'course.myEnrolment': () => ({ courseId: 'c1', status }),
        },
        { signedIn: true },
      );

      await vi.waitFor(() =>
        expect(navigate).toHaveBeenCalledWith({
          to: '/learn/$courseId/lesson/$lessonId',
          params: { courseId: 'c1', lessonId: 'l1' },
          replace: true,
        }),
      );
    },
  );

  it('sends an enrolled student to the lesson even when the course is gone', async () => {
    renderPage(
      {
        'course.publicView': () => {
          throw new ApiError('NOT_FOUND', 'Not found');
        },
        'course.myEnrolment': () => ({ courseId: 'c1', status: 'active' }),
      },
      { signedIn: true },
    );

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(
      screen.queryByText('This preview is no longer available.'),
    ).toBeNull();
  });

  it('keeps a student whose enrolment was dropped on the preview', async () => {
    renderPage(
      {
        'course.publicView': () => outline(true),
        'freePreview.lesson': () => previewLesson(items),
        'course.myEnrolment': () => ({ courseId: 'c1', status: 'dropped' }),
      },
      { signedIn: true },
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Welcome' }),
    ).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('has no arrow icon in any button', async () => {
    const { container } = renderPage({
      'course.publicView': () => outline(true),
      'freePreview.lesson': () => previewLesson(items),
    });

    await screen.findByRole('heading', { level: 1, name: 'Welcome' });
    expect(container.querySelector('button svg[class*="arrow"]')).toBeNull();
  });
});
