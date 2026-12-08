/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { resolveBrand } from '@discava/common-branding/brand';
import { BrandContextProvider } from '@discava/common-web-utils/brand';
import { RuntimeConfigContext } from '@discava/common-web-utils/runtime-config';
import {
  parseSearch,
  stringifySearch,
} from '@discava/common-web-utils/search-text';
import {
  type ApiCall,
  fakeTrpcFetch,
  type Handler,
} from '@discava/common-web-utils/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { createTRPCClient, httpLink } from '@trpc/client';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import { createElement } from 'react';
import { AuthContext, type AuthContextProps } from 'react-oidc-context';
import { CoreApiTRPCContext, InstructorApiTRPCContext } from '../api';
import { routeTree } from '../routeTree.gen';

const PUBLIC_MEDIA_URL = 'https://media.test/';

// Opens the portal's own route tree at `path`, signed in as an instructor,
// with every procedure of both APIs answered by `handlers` (keyed by path, e.g.
// 'course.list'). Unlike renderWithInstructorApi, the layout and the router are
// the real ones, so a route's loading and error branches show as they do in
// the browser.
export const renderRoute = (
  path: string,
  handlers: Record<string, Handler>,
) => {
  const calls: ApiCall[] = [];
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  // One handler map answers both APIs: procedure paths don't collide.
  const clientFor = () =>
    createTRPCClient<never>({
      links: [
        httpLink({
          url: 'http://api.test/',
          fetch: fakeTrpcFetch(handlers, calls),
        }),
      ],
    } as never);
  const client = clientFor();
  const optionsProxy = createTRPCOptionsProxy({ client, queryClient } as never);
  const auth = {
    isLoading: false,
    isAuthenticated: true,
    user: {
      access_token: 'test-token',
      profile: { sub: 'instructor-1', 'cognito:groups': ['instructor'] },
    },
    signoutRedirect: async () => {},
  } as unknown as AuthContextProps;
  const router = createRouter({
    parseSearch,
    stringifySearch,
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { runtimeConfig: undefined, auth },
  });
  const value = { client, optionsProxy } as never;
  render(
    createElement(
      RuntimeConfigContext.Provider,
      {
        value: { media: { PublicMediaBucket: PUBLIC_MEDIA_URL }, portals: {} },
      },
      createElement(
        AuthContext.Provider,
        { value: auth },
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(
            CoreApiTRPCContext.Provider,
            { value },
            createElement(
              InstructorApiTRPCContext.Provider,
              { value },
              createElement(
                BrandContextProvider,
                { value: resolveBrand(undefined, PUBLIC_MEDIA_URL) },
                createElement(RouterProvider, { router }),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  return { calls, router, queryClient };
};
