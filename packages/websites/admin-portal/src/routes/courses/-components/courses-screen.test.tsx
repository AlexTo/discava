/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { RouterProvider } from '@tanstack/react-router';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  type Handler,
  renderWithAdminApi,
} from '../../../test/render-with-admin-api';
import { routerFor } from '../../../test/router-for';
import { coursesSearch } from '../../-search';
import { parseCourseRef } from './course-ref';
import { CoursesScreen } from './courses-screen';

const ID = '3f2b8c1e-5a47-4d0e-9b61-0c2d7e9a1f34';

const physics = {
  courseId: ID,
  title: 'Physics',
  state: 'in_review',
  takenDown: false,
  instructorNames: ['Ada L.', 'Bo K.'],
  priceAmount: 1999,
  currency: 'USD',
  submittedAt: '2026-11-20T10:00:00.000Z',
  updatedAt: '2026-11-21T10:00:00.000Z',
};
const maths = {
  ...physics,
  courseId: '4f2b8c1e-5a47-4d0e-9b61-0c2d7e9a1f35',
  title: 'Maths',
  state: 'published',
  priceAmount: 0,
  submittedAt: undefined,
};

const render = async (
  handlers: Record<string, Handler> = {},
  entry = '/courses',
) => {
  const router = routerFor(
    '/courses',
    { component: CoursesScreen, validateSearch: coursesSearch },
    entry,
  );
  await router.load();
  const rendered = renderWithAdminApi(<RouterProvider router={router} />, {
    handlers: {
      'course.list': () => ({ items: [physics], cursor: null }),
      ...handlers,
    },
  });
  return { ...rendered, router };
};

describe('parseCourseRef', () => {
  it('takes a student link, an instructor link and a bare ID', () => {
    expect(parseCourseRef(`https://learn.example.com/learn/${ID}`)).toBe(ID);
    expect(
      parseCourseRef(`https://teach.example.com/my-courses/${ID}/edit`),
    ).toBe(ID);
    expect(parseCourseRef(`  ${ID.toUpperCase()} `)).toBe(ID);
  });

  it('rejects anything else', () => {
    expect(parseCourseRef('')).toBeUndefined();
    expect(parseCourseRef('physics')).toBeUndefined();
    expect(parseCourseRef('https://example.com/learn/abc')).toBeUndefined();
  });
});

describe('the Courses screen', () => {
  it('lists the waiting courses by default', async () => {
    const rendered = await render();

    const link = await screen.findByRole('link', { name: 'Physics' });
    expect(link).toHaveAttribute('href', `/courses/${ID}?state=in_review`);
    const row = link.closest('tr') as HTMLElement;
    expect(within(row).getByText('Ada L., Bo K.')).toBeInTheDocument();
    expect(within(row).getByText('$19.99')).toBeInTheDocument();
    expect(rendered.calls.find((c) => c.path === 'course.list')?.input).toEqual(
      expect.objectContaining({ state: 'in_review', limit: 20 }),
    );
  });

  it('marks a waiting course changed after its submission', async () => {
    await render({
      'course.list': () => ({
        items: [
          { ...physics, changedAfterSubmission: true },
          {
            ...physics,
            courseId: '5f2b8c1e-5a47-4d0e-9b61-0c2d7e9a1f36',
            title: 'Chemistry',
            changedAfterSubmission: false,
          },
        ],
        cursor: null,
      }),
    });

    const marked = (
      await screen.findByRole('link', { name: 'Physics' })
    ).closest('tr') as HTMLElement;
    expect(within(marked).getByText('Changed after submission')).toBeVisible();
    const plain = screen
      .getByRole('link', { name: 'Chemistry' })
      .closest('tr') as HTMLElement;
    expect(within(plain).queryByText('Changed after submission')).toBeNull();
  });

  it('shows each state the picker offers, and keeps it in the address', async () => {
    const rendered = await render({
      'course.list': () => ({ items: [maths], cursor: null }),
    });

    await rendered.user.selectOptions(
      await screen.findByLabelText('Show'),
      'published',
    );

    expect(await screen.findByText('Free')).toBeInTheDocument();
    expect(rendered.router.state.location.search).toEqual({
      state: 'published',
    });
  });

  it('starts from the state in the address', async () => {
    const rendered = await render({}, '/courses?state=taken_down');

    await screen.findByRole('link', { name: 'Physics' });
    expect(screen.getByLabelText('Show')).toHaveValue('taken_down');
    expect(
      rendered.calls.find((c) => c.path === 'course.list')?.input,
    ).toMatchObject({ state: 'taken_down' });
  });

  it('finds courses by title and keeps the title in the address', async () => {
    const rendered = await render();
    await screen.findByRole('link', { name: 'Physics' });

    await rendered.user.type(screen.getByLabelText('Find by title'), ' phys ');
    await rendered.user.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() =>
      expect(rendered.router.state.location.search).toEqual({
        state: 'in_review',
        title: 'phys',
      }),
    );
    await waitFor(() =>
      expect(
        rendered.calls.filter((c) => c.path === 'course.list').at(-1)?.input,
      ).toMatchObject({ state: 'in_review', title: 'phys' }),
    );
  });

  it('starts from the title in the address, keeps it across states, and clears it', async () => {
    const rendered = await render({}, '/courses?title=phys');

    await screen.findByRole('link', { name: 'Physics' });
    expect(screen.getByLabelText('Find by title')).toHaveValue('phys');
    expect(
      rendered.calls.find((c) => c.path === 'course.list')?.input,
    ).toMatchObject({ title: 'phys' });

    await rendered.user.selectOptions(screen.getByLabelText('Show'), 'draft');
    await waitFor(() =>
      expect(rendered.router.state.location.search).toEqual({
        state: 'draft',
        title: 'phys',
      }),
    );

    await rendered.user.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() =>
      expect(rendered.router.state.location.search).toEqual({
        state: 'draft',
      }),
    );
    expect(screen.getByLabelText('Find by title')).toHaveValue('');
  });

  it.each(['2024', '3.10', '1e3', 'null', 'true'])(
    'keeps the title %s from the address as typed',
    async (text) => {
      const rendered = await render(
        {},
        `/courses?state=published&title=${text}`,
      );

      expect(screen.getByLabelText('Find by title')).toHaveValue(text);
      expect(rendered.router.state.location.search).toEqual({
        state: 'published',
        title: text,
      });
      await waitFor(() =>
        expect(
          rendered.calls.find((c) => c.path === 'course.list')?.input,
        ).toMatchObject({ state: 'published', title: text }),
      );
    },
  );

  it('writes a typed number-like title to the address without quotes', async () => {
    const rendered = await render();

    await rendered.user.type(screen.getByLabelText('Find by title'), '2024');
    await rendered.user.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() =>
      expect(rendered.router.state.location.searchStr).toBe(
        '?state=in_review&title=2024',
      ),
    );
  });

  it('says when no course has the title', async () => {
    await render(
      { 'course.list': () => ({ items: [], cursor: null }) },
      '/courses?state=draft&title=zzz',
    );

    expect(
      await screen.findByText(
        'No draft courses have a title containing "zzz".',
      ),
    ).toBeInTheDocument();
  });

  it('says when no course waiting for review has the title', async () => {
    await render(
      { 'course.list': () => ({ items: [], cursor: null }) },
      '/courses?title=zzz',
    );

    expect(
      await screen.findByText(
        'No courses waiting for review have a title containing "zzz".',
      ),
    ).toBeInTheDocument();
  });

  it('says when no course is waiting for review', async () => {
    await render({ 'course.list': () => ({ items: [], cursor: null }) });

    expect(
      await screen.findByText('No courses are waiting for review'),
    ).toBeInTheDocument();
  });

  it('reads on past an empty page, and shows no Show more under an empty list', async () => {
    const rendered = await render(
      {
        'course.list': (input: unknown) =>
          (input as { cursor?: string }).cursor
            ? { items: [], cursor: null }
            : { items: [], cursor: 'next' },
      },
      '/courses?state=taken_down',
    );

    expect(
      await screen.findByText('No taken down courses.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    expect(rendered.calls.filter((c) => c.path === 'course.list')).toHaveLength(
      2,
    );
  });

  it('pages with Show more', async () => {
    const rendered = await render({
      'course.list': (input: unknown) =>
        (input as { cursor?: string }).cursor
          ? { items: [maths], cursor: null }
          : { items: [physics], cursor: 'next' },
    });

    await rendered.user.click(
      await screen.findByRole('button', { name: 'Show more' }),
    );

    expect(await screen.findByRole('link', { name: 'Maths' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Physics' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('shows a failed load with a way to retry', async () => {
    await render({
      'course.list': () => {
        throw new Error('x');
      },
    });

    expect(
      await screen.findByRole('button', { name: /Try again/ }),
    ).toBeInTheDocument();
  });

  it('keeps focus on the page when Try again removes the alert', async () => {
    let fail = true;
    const rendered = await render({
      'course.list': () => {
        if (fail) throw new Error('x');
        return { items: [physics], cursor: null };
      },
    });

    const retry = await screen.findByRole('button', { name: /Try again/ });
    retry.focus();
    fail = false;
    await rendered.user.click(retry);

    expect(await screen.findByRole('link', { name: 'Physics' })).toBeVisible();
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  it('opens a course from a pasted link', async () => {
    const rendered = await render();

    await rendered.user.type(
      await screen.findByLabelText('Open a course'),
      `https://learn.example.com/learn/${ID}{Enter}`,
    );

    await waitFor(() =>
      expect(rendered.router.state.location.pathname).toBe(`/courses/${ID}`),
    );
  });

  it('asks again when the text is not a course', async () => {
    const rendered = await render();

    await rendered.user.type(
      await screen.findByLabelText('Open a course'),
      'nonsense{Enter}',
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/link or ID/);
    expect(rendered.router.state.location.pathname).toBe('/courses');
  });
});
