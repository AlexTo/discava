/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Button } from '@discava/common-shadcn/components/ui/button';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { Link } from '@tanstack/react-router';
import { PageContainer } from './page-container';

// What an address with no page shows. The root route renders it inside the
// site layout, so the header and footer stay around it.
export const NotFoundPage = () => {
  usePageTitle('Page not found');

  return (
    <PageContainer className="space-y-4">
      <h1 className="text-balance text-2xl font-bold tracking-tight">
        Page not found
      </h1>
      <p className="text-sm text-muted-foreground">
        There's no page at this address.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/">Go to the home page</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/search" search={{}}>
            Search courses
          </Link>
        </Button>
      </div>
    </PageContainer>
  );
};

export default NotFoundPage;
