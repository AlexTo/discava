/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  type Handler,
  renderWithAdminApi,
} from '../test/render-with-admin-api';
import { Route } from './index';

// Link needs a router context this test doesn't set up; a plain anchor keeps
// its `to` as the href, which shows where each card leads.
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { mockRouter } = await import('@discava/common-web-utils/testing');
  return mockRouter(importOriginal, {
    Link: ({
      children,
      to,
      ...props
    }: { to: string } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
  });
});

const AdminHome = Route.options.component!;

const render = (handlers: Record<string, Handler> = {}) =>
  renderWithAdminApi(<AdminHome />, {
    handlers: {
      'category.list': () => [
        {
          categoryId: 'a',
          name: 'Art',
          slug: 'art',
          status: 'active',
          courseCount: 1,
        },
        {
          categoryId: 'b',
          name: 'Old',
          slug: 'old',
          status: 'archived',
          courseCount: 0,
        },
      ],
      'course.queueSummary': () => ({ waiting: 0, oldestSubmittedAt: null }),
      ...handlers,
    },
  });

describe('the admin home page', () => {
  it('is not the scaffold', async () => {
    render();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Admin' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/new React website/)).not.toBeInTheDocument();
  });

  it('links to each admin area with a description', async () => {
    render();

    const links = (await screen.findAllByRole('link')).filter(
      (link) => link.getAttribute('href') !== '/courses',
    );
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/categories',
      '/reviews',
      '/certificates',
      '/payments',
      '/settings/branding',
      '/settings/notifications',
    ]);
    expect(links).toHaveLength(6);
    for (const name of [
      'Categories',
      'Reviews',
      'Certificates',
      'Payments',
      'Branding',
      'Notification settings',
    ]) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    }
    expect(screen.getByText('Notification settings')).toBeInTheDocument();
    expect(
      screen.getByText(/Choose which notifications also reach you/),
    ).toBeInTheDocument();
  });

  it('shows the active category count from the admin API', async () => {
    render();

    expect(await screen.findByText('1 active category')).toBeInTheDocument();
  });

  it('shows no category figure when its query fails', async () => {
    render({
      'category.list': () => {
        throw new ApiError('INTERNAL_SERVER_ERROR', 'boom');
      },
    });

    expect(await screen.findByText('Categories')).toBeInTheDocument();
    expect(screen.queryByText(/active categor/)).not.toBeInTheDocument();
  });
});

describe('the course review card', () => {
  const hoursAgo = (hours: number) =>
    new Date(Date.now() - hours * 3_600_000).toISOString();

  it('shows the count and how long the oldest has waited', async () => {
    render({
      'course.queueSummary': () => ({
        waiting: 3,
        oldestSubmittedAt: hoursAgo(72),
      }),
    });

    expect(
      await screen.findByText(
        '3 courses waiting for review. The oldest has waited 3 days.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Review courses' }),
    ).toHaveAttribute('href', '/courses');
  });

  it('uses the singular for one course', async () => {
    render({
      'course.queueSummary': () => ({
        waiting: 1,
        oldestSubmittedAt: hoursAgo(1),
      }),
    });

    expect(
      await screen.findByText(
        '1 course waiting for review. The oldest has waited 1 hour.',
      ),
    ).toBeInTheDocument();
  });

  it('says when the oldest has waited under a minute', async () => {
    render({
      'course.queueSummary': () => ({
        waiting: 2,
        oldestSubmittedAt: new Date().toISOString(),
      }),
    });

    expect(
      await screen.findByText(
        '2 courses waiting for review. The oldest has waited less than a minute.',
      ),
    ).toBeInTheDocument();
  });

  it('says so when nothing is waiting', async () => {
    render();

    expect(
      await screen.findByText('No courses are waiting for review.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/The oldest has waited/)).not.toBeInTheDocument();
  });

  it('offers Try again when the load fails, and recovers', async () => {
    let fail = true;
    render({
      'course.queueSummary': () => {
        if (fail) throw new ApiError('INTERNAL_SERVER_ERROR', 'boom');
        return { waiting: 2, oldestSubmittedAt: hoursAgo(5) };
      },
    });

    const retry = await screen.findByRole('button', { name: 'Try again' });
    fail = false;
    retry.click();

    expect(
      await screen.findByText(
        '2 courses waiting for review. The oldest has waited 5 hours.',
      ),
    ).toBeInTheDocument();
  });
});

describe('the admin home page, as a page', () => {
  it('names the tab', () => {
    render();

    expect(document.title).toBe('Home · Discava');
  });
});
