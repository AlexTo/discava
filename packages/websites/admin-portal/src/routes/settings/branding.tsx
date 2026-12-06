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
import { BrandingForm, type SavedBrand } from './-components/branding-form';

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
  // What the form started from. A background refetch that brings a revision
  // the form did not cause leaves it alone, so typed edits survive; only the
  // form's own save or an explicit Reload moves it.
  const [baseline, setBaseline] = useState<SavedBrand | null>(null);
  // Counts restarts, so Reload starts the form again even at the same revision.
  const [restarts, setRestarts] = useState(0);
  if (baseline === null && query.data) {
    setBaseline(query.data);
  }
  const saved = baseline;
  const changedElsewhere =
    query.data !== undefined &&
    saved !== null &&
    query.data.revision > saved.revision;
  const { refetch } = query;
  const onReload = useCallback(async () => {
    const result = await refetch();
    if (result.data) {
      setBaseline(result.data);
      setRestarts((count) => count + 1);
    }
  }, [refetch]);
  const onSaved = useCallback((result: SavedBrand) => {
    setBaseline(result);
    setRestarts((count) => count + 1);
    setJustSaved(true);
  }, []);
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
      {changedElsewhere && (
        <ErrorAlert
          header="The branding was changed elsewhere"
          onRetry={onReload}
          retryLabel="Reload"
        >
          Your edits stay here until you reload.
        </ErrorAlert>
      )}
      {saved && (
        <BrandingForm
          key={`${saved.revision}-${restarts}`}
          saved={saved}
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
