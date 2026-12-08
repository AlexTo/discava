/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Handler,
  renderWithInstructorApi,
} from '../../../../test/render-with-instructor-api';

let hash = '';

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { mockRouter } = await import('@discava/common-web-utils/testing');
  return mockRouter(importOriginal, {
    useLocation: () => ({ pathname: '/my-courses/c1' }),
    useRouterState: ({
      select,
    }: {
      select: (state: { location: { hash: string } }) => string;
    }) => select({ location: { hash } }),
    Link: ({
      children,
      to,
      hash,
    }: {
      children: React.ReactNode;
      to: string;
      hash?: string;
    }) => <a href={hash ? `/my-courses/c1#${hash}` : to}>{children}</a>,
  });
});

const { Route } = await import('./route');
const RouteComponent = Route.options.component!;

const course = (extra: Record<string, unknown> = {}) => ({
  courseId: 'c1',
  title: 'Course',
  status: 'published',
  review: { state: 'published', required: false },
  updatedAt: '2026-01-01T00:00:00.000Z',
  certificatesEnabled: true,
  certificateCriteria: { requireQuizPass: false, minUploadScorePercent: 0 },
  defaultFirstLessonPrompt: '',
  priceAmount: 0,
  priceCurrency: 'USD',
  modules: [],
  ...extra,
});

const render = (handlers: Record<string, Handler> = {}) =>
  renderWithInstructorApi(<RouteComponent />, {
    handlers: {
      'course.view': () => course(),
      'profile.get': () => ({}),
      'course.captionLanguages': () => ({
        languages: [],
        supported: [],
        enabled: true,
        maxLanguages: 3,
      }),
      'certificate.list': () => ({ items: [] }),
      'announcement.list': () => ({ items: [] }),
      'course.reviewHistory': () => ({ history: [] }),
      ...handlers,
    },
  });

beforeEach(() => {
  hash = '';
  vi.spyOn(Route, 'useParams').mockReturnValue({ courseId: 'c1' });
});

const h2s = () =>
  screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

describe('course editor', () => {
  it.each([
    ['in_review', 'Waiting for review'],
    ['taken_down', 'Taken down'],
  ])('badges a course whose review state is %s as %s', async (state, label) => {
    render({
      'course.view': () =>
        course({
          review: {
            state,
            required: true,
            submittedAt: '2026-11-20T10:00:00.000Z',
          },
        }),
    });

    await screen.findByRole('heading', { name: 'Course content' });
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
  });

  it('keeps a course an administrator took down editable, unlike a plain archived one', async () => {
    render({
      'course.view': () =>
        course({
          status: 'archived',
          review: { state: 'taken_down', required: true, takenDown: true },
        }),
    });

    await screen.findByRole('heading', { name: 'Course content' });
    expect(
      screen.queryByText(/This course is archived, so it can't be edited/),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText('Landing page').length).toBeGreaterThan(0);
  });

  it('keeps a plain archived course read-only', async () => {
    render({
      'course.view': () =>
        course({
          status: 'archived',
          review: { state: 'archived', required: false },
        }),
    });

    expect(
      await screen.findByText(/This course is archived, so it can't be edited/),
    ).toBeInTheDocument();
  });

  it('keeps a resubmitted taken-down course editable while it waits', async () => {
    render({
      'course.view': () =>
        course({
          status: 'archived',
          review: {
            state: 'in_review',
            required: true,
            takenDown: true,
            submittedAt: '2026-11-20T10:00:00.000Z',
          },
        }),
    });

    await screen.findByRole('heading', { name: 'Course content' });
    expect(
      screen.queryByText(/This course is archived, so it can't be edited/),
    ).not.toBeInTheDocument();
  });

  it('puts the course content first, then the settings, announcements and archived', async () => {
    render({
      'course.view': () =>
        course({
          modules: [
            {
              moduleId: 'm1',
              title: 'Gone',
              archivedAt: '2026-01-02T00:00:00.000Z',
              lessons: [],
            },
          ],
        }),
    });
    await screen.findByRole('heading', { name: 'Course content' });
    const names = h2s();
    const order = [
      'Course content',
      'Landing page',
      'Catalogue details',
      'Caption languages',
      'Certificates',
      'First-lesson prompt',
      'Price',
      'Announcements',
      'Archived',
    ];
    expect(names.filter((name) => order.includes(name ?? ''))).toEqual(order);
  });

  it('links to the sections on the page, and not to an absent one', async () => {
    render();
    const nav = await screen.findByRole('navigation', {
      name: 'Course sections',
    });
    expect(nav).toHaveTextContent('Announcements');
    expect(nav).not.toHaveTextContent('Archived');
  });

  it('keeps every linked heading clear of the sticky header when scrolled to', async () => {
    render({
      'course.view': () =>
        course({
          modules: [
            {
              moduleId: 'm1',
              title: 'Gone',
              archivedAt: '2026-01-02T00:00:00.000Z',
              lessons: [],
            },
          ],
        }),
    });
    const nav = await screen.findByRole('navigation', {
      name: 'Course sections',
    });
    await vi.waitFor(() =>
      expect(within(nav).getAllByRole('link')).toHaveLength(10),
    );
    for (const link of within(nav).getAllByRole('link')) {
      const id = link.getAttribute('href')?.split('#')[1] ?? '';
      // The portal's header is sticky and h-16 (4rem); the margin is wider.
      expect(document.getElementById(id)).toHaveClass('scroll-mt-20');
    }
  });

  it("waits for the sections' data before going to a section's address", async () => {
    hash = 'price';
    let answerCaptions = () => {};
    render({
      'course.captionLanguages': () =>
        new Promise((resolve) => {
          answerCaptions = () =>
            resolve({
              languages: [],
              supported: [],
              enabled: true,
              maxLanguages: 3,
            });
        }),
    });
    const price = await screen.findByRole('heading', { name: 'Price' });
    // The caption languages are still loading, and will push Price down.
    expect(price).not.toHaveFocus();
    answerCaptions();
    await vi.waitFor(() => expect(price).toHaveFocus());
  });

  it.each(['announcement.list', 'certificate.list'])(
    "waits for %s, which a section starts once the course shows, before going to a section's address",
    async (path) => {
      hash = 'announcements';
      let answer = () => {};
      render({
        [path]: () =>
          new Promise((resolve) => {
            answer = () => resolve({ items: [] });
          }),
      });
      const heading = await screen.findByRole('heading', {
        name: 'Announcements',
      });
      // Long enough for the scroll to have run, were it not held back.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(heading).not.toHaveFocus();
      answer();
      await vi.waitFor(() => expect(heading).toHaveFocus());
    },
  );

  it('asks for the caption languages once, for the route and the form together', async () => {
    const captions = vi.fn(() => ({
      languages: [],
      supported: [],
      enabled: true,
      maxLanguages: 3,
    }));
    render({ 'course.captionLanguages': captions });
    await screen.findByRole('heading', { name: 'Caption languages' });
    await vi.waitFor(() =>
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument(),
    );
    expect(captions).toHaveBeenCalledTimes(1);
  });

  it('has no link or section for captions when translation is off', async () => {
    render({
      'course.captionLanguages': () => ({
        languages: [],
        supported: [],
        enabled: false,
        maxLanguages: 3,
      }),
    });
    await screen.findByRole('heading', { name: 'Course content' });
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('link', { name: 'Captions' }),
      ).not.toBeInTheDocument(),
    );
  });
});
