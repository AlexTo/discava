/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type ApiCall,
  ApiError,
  type Handler,
  renderWithCoreApi,
} from '../test/render-with-core-api';
import { NotificationBell } from './notification-bell-container';

// There's no router in these renders; the portal's navigation is a spy.
const navigate = vi.fn();
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { mockRouter } = await import('@discava/common-web-utils/testing');
  return mockRouter(importOriginal, {
    useRouter: () => ({ navigate }),
  });
});

afterEach(() => {
  navigate.mockReset();
});

const portals = {
  StudentPortal: 'https://learn.example',
  InstructorPortal: 'https://teach.example',
  AdminPortal: 'https://admin.example',
};

const item = (position: string, overrides: Record<string, unknown> = {}) => ({
  position,
  type: 'assignment.graded',
  title: `Title ${position}`,
  body: `Body ${position}`,
  link: { portal: 'instructor', path: '/here/instructor' },
  occurredAt: new Date().toISOString(),
  read: false,
  ...overrides,
});

const handlers = (overrides: Record<string, Handler> = {}) => ({
  'notification.unreadCount': () => ({ unreadCount: 3 }),
  'notification.list': () => ({
    items: [item('c'), item('b', { read: true })],
    unreadCount: 3,
  }),
  'notification.markRead': () => ({ unreadCount: 2 }),
  'notification.markAllRead': () => ({ unreadCount: 0, more: false }),
  ...overrides,
});

const callsTo = (calls: ApiCall[], path: string) =>
  calls.filter((call) => call.path === path);

describe('NotificationBell container', () => {
  it('shows the unread count from the API', async () => {
    renderWithCoreApi(<NotificationBell portal="instructor" />, {
      handlers: handlers(),
      runtimeConfig: { portals },
    });

    // The first render of a cold file can take longer than findBy's default
    // second when CI runs every project's tests at once.
    expect(
      await screen.findByRole(
        'button',
        { name: 'Notifications, 3 unread' },
        { timeout: 10_000 },
      ),
    ).toHaveTextContent('3');
  });

  it('lists the notifications when opened, and not before', async () => {
    const { calls, user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      {
        handlers: handlers(),
        runtimeConfig: { portals },
      },
    );
    await screen.findByRole('button', { name: 'Notifications, 3 unread' });
    expect(callsTo(calls, 'notification.list')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: /Notifications/ }));

    expect(await screen.findByText('Title c')).toBeInTheDocument();
    expect(callsTo(calls, 'notification.list')).toHaveLength(1);
  });

  it('marks an unread item read, then follows its link', async () => {
    const { calls, user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      {
        handlers: handlers(),
        runtimeConfig: { portals },
      },
    );
    await user.click(
      await screen.findByRole('button', { name: /Notifications/ }),
    );

    await user.click(await screen.findByRole('link', { name: /Title c/ }));

    await waitFor(() =>
      expect(callsTo(calls, 'notification.markRead')).toHaveLength(1),
    );
    expect(callsTo(calls, 'notification.markRead')[0].input).toEqual({
      position: 'c',
    });
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/here/instructor' }),
    );
    // The list closes on select, so it doesn't sit over the next page.
    expect(screen.queryByText('Title c')).toBeNull();
    expect(
      await screen.findByRole('button', { name: 'Notifications, 2 unread' }),
    ).toBeInTheDocument();
  });

  it("doesn't mark an already read item read", async () => {
    const { calls, user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      {
        handlers: handlers(),
        runtimeConfig: { portals },
      },
    );
    await user.click(
      await screen.findByRole('button', { name: /Notifications/ }),
    );

    await user.click(await screen.findByRole('link', { name: /Title b/ }));

    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(callsTo(calls, 'notification.markRead')).toHaveLength(0);
    expect(screen.queryByText('Title c')).toBeNull();
  });

  it('gives a same-portal item its path as the address', async () => {
    const { user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      { handlers: handlers(), runtimeConfig: { portals } },
    );
    await user.click(
      await screen.findByRole('button', { name: /Notifications/ }),
    );

    const link = await screen.findByRole('link', { name: /Title c/ });
    expect(link).toHaveAttribute('href', '/here/instructor');
    expect(link).not.toHaveAttribute('target');
  });

  it('leaves a modified click to the browser, but still marks it read', async () => {
    const { calls, user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      { handlers: handlers(), runtimeConfig: { portals } },
    );
    await user.click(
      await screen.findByRole('button', { name: /Notifications/ }),
    );
    const link = await screen.findByRole('link', { name: /Title c/ });

    await user.keyboard('{Control>}');
    await user.click(link);
    await user.keyboard('{/Control}');

    await waitFor(() =>
      expect(callsTo(calls, 'notification.markRead')).toHaveLength(1),
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows an item read in the open list after a modified click', async () => {
    const { calls, user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      { handlers: handlers(), runtimeConfig: { portals } },
    );
    await user.click(
      await screen.findByRole('button', { name: /Notifications/ }),
    );
    const link = await screen.findByRole('link', { name: /Title c/ });
    expect(link).toHaveTextContent('Unread:');

    await user.keyboard('{Control>}');
    await user.click(link);
    await user.click(link);
    await user.keyboard('{/Control}');

    // The list stays open, so the item stops reading as unread, and a second
    // click doesn't mark it read again.
    await waitFor(() =>
      expect(
        screen.getByRole('link', { name: /Title c/ }),
      ).not.toHaveTextContent('Unread:'),
    );
    expect(callsTo(calls, 'notification.markRead')).toHaveLength(1);
  });

  it('marks an item read on a middle-click, leaving the page to the browser', async () => {
    const { calls, user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      { handlers: handlers(), runtimeConfig: { portals } },
    );
    await user.click(
      await screen.findByRole('button', { name: /Notifications/ }),
    );
    const link = await screen.findByRole('link', { name: /Title c/ });

    await user.pointer({ keys: '[MouseMiddle]', target: link });

    await waitFor(() =>
      expect(callsTo(calls, 'notification.markRead')).toHaveLength(1),
    );
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /Title c/ })).toBeInTheDocument();
  });

  it('links to the bare path when the other portal has no address', async () => {
    const { user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      {
        handlers: handlers({
          'notification.list': () => ({
            items: [
              item('c', { link: { portal: 'student', path: '/over/there' } }),
            ],
            unreadCount: 1,
          }),
        }),
        runtimeConfig: { portals: {} },
      },
    );
    await user.click(
      await screen.findByRole('button', { name: /Notifications/ }),
    );

    expect(
      await screen.findByRole('link', { name: /Title c/ }),
    ).toHaveAttribute('href', '/over/there');
  });

  it("links to another portal's address in a new tab", async () => {
    const { user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      {
        handlers: handlers({
          'notification.list': () => ({
            items: [
              item('c', { link: { portal: 'student', path: '/over/there' } }),
            ],
            unreadCount: 1,
          }),
        }),
        runtimeConfig: { portals },
      },
    );
    await user.click(
      await screen.findByRole('button', { name: /Notifications/ }),
    );

    const link = await screen.findByRole('link', { name: /Title c/ });
    expect(link).toHaveAttribute('href', 'https://learn.example/over/there');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveTextContent('Opens the student portal in a new tab');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('marks all as read with the newest shown position', async () => {
    const { calls, user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      {
        handlers: handlers(),
        runtimeConfig: { portals },
      },
    );
    await user.click(
      await screen.findByRole('button', { name: /Notifications/ }),
    );
    await screen.findByText('Title c');

    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));

    await waitFor(() =>
      expect(callsTo(calls, 'notification.markAllRead')).toHaveLength(1),
    );
    expect(callsTo(calls, 'notification.markAllRead')[0].input).toEqual({
      through: 'c',
    });
    expect(
      await screen.findByRole('button', { name: 'Notifications' }),
    ).toBeInTheDocument();
  });

  it('repeats mark all while the API says there is more', async () => {
    let call = 0;
    const { calls, user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      {
        handlers: handlers({
          'notification.markAllRead': () => {
            call += 1;
            return { unreadCount: call === 1 ? 5 : 0, more: call === 1 };
          },
        }),
        runtimeConfig: { portals },
      },
    );
    await user.click(
      await screen.findByRole('button', { name: /Notifications/ }),
    );
    await screen.findByText('Title c');

    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));

    await waitFor(() =>
      expect(callsTo(calls, 'notification.markAllRead')).toHaveLength(2),
    );
  });

  it('shows the error state when the list fails', async () => {
    const { user } = renderWithCoreApi(
      <NotificationBell portal="instructor" />,
      {
        handlers: handlers({
          'notification.list': () => {
            throw new ApiError('INTERNAL_SERVER_ERROR', 'boom');
          },
        }),
        runtimeConfig: { portals },
      },
    );
    await user.click(
      await screen.findByRole('button', { name: /Notifications/ }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "We couldn't load your notifications.",
    );
    expect(
      screen.getByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument();
  });
});
