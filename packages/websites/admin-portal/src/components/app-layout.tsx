/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  type PortalNavItem,
  PortalShell,
} from '@discava/common-shadcn/components/portal-shell';
import type { UserMenuItem } from '@discava/common-shadcn/components/user-menu';
import {
  Award,
  BookCheck,
  CreditCard,
  Home,
  MessageSquareText,
  Tags,
} from 'lucide-react';
import type * as React from 'react';

const navItems: PortalNavItem[] = [
  { label: 'Home', to: '/', icon: Home },
  { label: 'Categories', to: '/categories', icon: Tags },
  { label: 'Courses', to: '/courses', icon: BookCheck },
  { label: 'Reviews', to: '/reviews', icon: MessageSquareText },
  { label: 'Certificates', to: '/certificates', icon: Award },
  { label: 'Payments', to: '/payments', icon: CreditCard },
];

// Static labels for path segments, which the breadcrumb would otherwise show
// as the raw URL segment.
export const segmentLabels = {
  categories: 'Categories',
  courses: 'Courses',
  reviews: 'Reviews',
  certificates: 'Certificates',
  payments: 'Payments',
  settings: 'Settings',
  notifications: 'Notification settings',
  branding: 'Branding',
};

// Shown for a path parameter whose title hasn't loaded (or failed to), so the
// breadcrumb never shows an ID.
const paramLabels = {
  courseId: 'Course',
};

// Beside the shared "Notification settings" entry.
const userMenuItems: UserMenuItem[] = [
  { label: 'Branding', to: '/settings/branding' },
];

const AppLayout = ({ children }: { children: React.ReactNode }) => (
  <PortalShell
    portal="admin"
    label="Admin"
    navItems={navItems}
    segmentLabels={segmentLabels}
    paramLabels={paramLabels}
    userMenuItems={userMenuItems}
  >
    {children}
  </PortalShell>
);

export default AppLayout;
