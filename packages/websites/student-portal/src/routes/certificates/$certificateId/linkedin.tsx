/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { Button } from '@discava/common-shadcn/components/ui/button';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useCoreApi, useCoreApiClient } from '../../../api';
import { useLinkedInAddToProfileUrl } from '../../../components/add-to-linkedin-button';

// How long the click's record may hold up the redirect to LinkedIn.
const RECORD_TIMEOUT_MS = 2000;

type EmailSource = 'issued-email' | 'reminder-email';

// The link in a certificate email. Public: it records the first use of
// "Add to LinkedIn profile", then replaces the page with LinkedIn's form,
// whether or not the record worked.
export const Route = createFileRoute('/certificates/$certificateId/linkedin')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { source: EmailSource } => ({
    source:
      search.source === 'reminder-email' ? 'reminder-email' : 'issued-email',
  }),
  component: RouteComponent,
});

const isNotFound = (error: unknown) =>
  (error as { data?: { code?: string } } | null)?.data?.code === 'NOT_FOUND';

// Keeps the address this page was opened from out of the request to LinkedIn.
const useNoReferrer = () => {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'referrer';
    meta.content = 'no-referrer';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
};

function RouteComponent() {
  usePageTitle('Add to LinkedIn');
  const { certificateId } = Route.useParams();
  const { source } = Route.useSearch();
  const trpc = useCoreApi();
  const client = useCoreApiClient();
  useNoReferrer();

  const query = useQuery(
    trpc.certificate.verify.queryOptions({ certificateId }, { retry: false }),
  );

  if (query.isError) {
    return isNotFound(query.error) ? (
      <Message>
        <h1 className="text-balance text-2xl font-bold tracking-tight">
          Certificate not found
        </h1>
        <p className="text-sm text-muted-foreground">
          Check the certificate ID and try again.
        </p>
        <Button variant="outline" asChild>
          <Link to="/">Go to the home page</Link>
        </Button>
      </Message>
    ) : (
      <Message>
        <h1 className="sr-only">Add to LinkedIn</h1>
        <ErrorAlert
          type="error"
          header="Couldn't open LinkedIn"
          onRetry={() => void query.refetch()}
        >
          {apiErrorMessage(query.error)}
        </ErrorAlert>
      </Message>
    );
  }

  // A revoked certificate is not for LinkedIn.
  if (query.data?.status === 'revoked') {
    return (
      <Message>
        <h1 className="text-balance text-2xl font-bold tracking-tight">
          Certificate revoked
        </h1>
        <p className="text-sm text-muted-foreground">
          This certificate has been revoked and can't be added to LinkedIn.
        </p>
      </Message>
    );
  }

  return (
    <Redirect
      certificate={query.data?.status === 'valid' ? query.data : undefined}
      source={source}
      record={(id, from) =>
        client.certificate.recordLinkedInClick.mutate({
          certificateId: id,
          source: from,
        })
      }
    />
  );
}

const Message = ({ children }: { children: React.ReactNode }) => (
  <main className="mx-auto w-full max-w-2xl space-y-4 px-6 py-16 text-center">
    {children}
  </main>
);

function Redirect({
  certificate,
  source,
  record,
}: {
  certificate:
    | { certificateId: string; courseTitle: string; completedAt: string }
    | undefined;
  source: EmailSource;
  record: (certificateId: string, source: EmailSource) => Promise<unknown>;
}) {
  const url = useLinkedInAddToProfileUrl(
    certificate ?? { certificateId: '', courseTitle: '', completedAt: '' },
  );
  // Read at run time so a new function each render doesn't restart the effect.
  const recordRef = useRef(record);
  recordRef.current = record;
  const certificateId = certificate?.certificateId;

  useEffect(() => {
    if (!certificateId) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, RECORD_TIMEOUT_MS);
    });
    const recorded = Promise.resolve()
      .then(() => recordRef.current(certificateId, source))
      .catch(() => {});
    void Promise.race([recorded, timeout]).then(() => {
      if (!cancelled) {
        window.location.replace(url);
      }
    });
    // Leaving the page, or a rerun, drops the pending redirect.
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [certificateId, source, url]);

  return (
    <Message>
      <h1 className="text-balance text-2xl font-bold tracking-tight">
        Opening LinkedIn…
      </h1>
      {certificate ? (
        <p className="text-sm">
          <a className="underline" href={url}>
            Continue to LinkedIn
          </a>
        </p>
      ) : null}
    </Message>
  );
}
