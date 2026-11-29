/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { LoadingState } from '@discava/common-shadcn/components/loading-state';
import { StatusMessage } from '@discava/common-shadcn/components/status-message';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { useAdminApi } from '../../api';
import { BrandingForm } from './-components/branding-form';

// The platform's logo and icon (and, as they arrive, name, share image and
// colour), seen by every visitor of every portal and public page.
export const Route = createFileRoute('/settings/branding')({
  component: BrandingSettings,
});

function BrandingSettings() {
  usePageTitle('Branding', 'Settings');
  const trpc = useAdminApi();
  const query = useQuery(trpc.branding.get.queryOptions());
  // Outside the form, which starts again from the saved brand after a save.
  const [justSaved, setJustSaved] = useState(false);
  // Counts reloads, so Reload starts the form again even at the same revision.
  const [reloads, setReloads] = useState(0);
  const onReload = useCallback(async () => {
    await query.refetch();
    setReloads((count) => count + 1);
  }, [query.refetch]);
  const onSaved = useCallback(() => setJustSaved(true), []);
  const onEdited = useCallback(() => setJustSaved(false), []);

  return (
    <section className="max-w-3xl space-y-6">
      <h1 className="text-balance text-2xl font-bold tracking-tight">
        Branding
      </h1>
      <p className="text-sm text-muted-foreground">
        Set how the platform looks to everyone who visits it. Changes reach
        visitors within 5 minutes of saving.
      </p>
      {query.isPending && <LoadingState label="Loading the branding…" />}
      {query.isError && (
        <ErrorAlert
          type="error"
          header="Couldn't load the branding"
          onRetry={() => query.refetch()}
        >
          {apiErrorMessage(query.error)}
        </ErrorAlert>
      )}
      {query.data && (
        <BrandingForm
          // A new revision (a save, or a reload after a conflict) starts the
          // form again from what is saved. A background refetch with the same
          // revision keeps what was typed.
          key={`${query.data.revision}-${reloads}`}
          saved={query.data}
          onReload={onReload}
          onSaved={onSaved}
          onEdited={onEdited}
          focusSave={justSaved}
        />
      )}
      <StatusMessage
        message={
          justSaved ? 'Branding saved. Visitors see it within 5 minutes.' : ''
        }
        visuallyHidden
      />
      {justSaved && (
        // Shown for sighted users; the StatusMessage above is the announcement.
        <div aria-hidden="true">
          <ErrorAlert header="Branding saved">
            Branding saved. Visitors see it within 5 minutes.
          </ErrorAlert>
        </div>
      )}
    </section>
  );
}
