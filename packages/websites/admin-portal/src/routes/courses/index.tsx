/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { createFileRoute } from '@tanstack/react-router';
import { coursesSearch } from '../-search';
import { CoursesScreen } from './-components/courses-screen';

export const Route = createFileRoute('/courses/')({
  validateSearch: coursesSearch,
  component: CoursesScreen,
});
