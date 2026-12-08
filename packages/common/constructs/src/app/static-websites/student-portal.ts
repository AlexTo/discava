/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Duration } from 'aws-cdk-lib';
import {
  AllowedMethods,
  CacheHeaderBehavior,
  CachePolicy,
  Function as CloudFrontFunction,
  FunctionCode,
  FunctionEventType,
  FunctionRuntime,
  OriginRequestHeaderBehavior,
  OriginRequestPolicy,
  ViewerProtocolPolicy,
} from 'aws-cdk-lib/aws-cloudfront';
import { FunctionUrlOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { FunctionUrlAuthType } from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import * as url from 'url';
import { StaticWebsite, StaticWebsiteProps } from '../../core/index.js';
import { CoreApiPageRenderer } from '../lambda-functions/index.js';

/** What the student portal's page renderer needs to know. */
export interface PageRendererProps {
  /** Whether search engines may index the pages. */
  readonly allowSearchEngineIndexing: boolean;
  readonly reservedConcurrency: number;
  /**
   * The name of the SSM parameter (`pageRendererParameterName`) the renderer
   * reads the table's name and the public media base URL from. A name rather
   * than a reference, since the parameter is in a stack that depends on this
   * one.
   */
  readonly settingsParameterName: string;
  /** The hosts pages may name as their own; empty allows `*.cloudfront.net`. */
  readonly allowedHosts: string[];
}

export type StudentPortalProps = Omit<
  StaticWebsiteProps,
  'websiteName' | 'websiteFilePath'
> & {
  /** Serve landing pages, instructor profiles, the site map and robots.txt from a Lambda. */
  readonly pageRenderer?: PageRendererProps;
};

// The paths the renderer answers; every other path is the static site. A
// `/x/*` pattern doesn't match the bare `/x`, so each prefix is listed twice:
// the bare path gets the renderer's `noindex` 404 rather than the SPA's 200.
const PAGE_RENDERER_PATHS = [
  '/learn',
  '/learn/*',
  '/instructors',
  '/instructors/*',
  '/certificates',
  '/certificates/*',
  '/sitemap.xml',
  '/robots.txt',
];

export class StudentPortal extends StaticWebsite {
  /**
   * The renderer's role ARN, as a plain string. Not an `IGrantable`: a grant
   * made on this stack's role would put the policy here, referencing the
   * table and settings parameter of the Data stack, which depends on this one. The
   * Data stack imports the role by this ARN and grants on the import.
   */
  public readonly pageRendererRoleArn?: string;

  constructor(
    scope: Construct,
    id: string,
    { pageRenderer, ...props }: StudentPortalProps = {},
  ) {
    super(scope, id, {
      ...props,
      websiteName: 'StudentPortal',
      websiteFilePath: url.fileURLToPath(
        new URL(
          '../../../../../../dist/packages/websites/student-portal/bundle',
          import.meta.url,
        ),
      ),
    });

    if (!pageRenderer) {
      return;
    }

    const renderer = new CoreApiPageRenderer(this, 'PageRenderer', {
      reservedConcurrentExecutions: pageRenderer.reservedConcurrency,
      environment: {
        PAGE_RENDERER_PARAMETER: pageRenderer.settingsParameterName,
        WEBSITE_BUCKET: this.websiteBucket.bucketName,
        ALLOW_SEARCH_ENGINE_INDEXING: String(
          pageRenderer.allowSearchEngineIndexing,
        ),
        ALLOWED_HOSTS: pageRenderer.allowedHosts.join(','),
      },
    });
    // The page template, and nothing else in the bucket.
    renderer.addToRolePolicy(
      new PolicyStatement({
        actions: ['s3:GetObject'],
        resources: [this.websiteBucket.arnForObjects('index.html')],
      }),
    );
    this.websiteBucket.encryptionKey?.grantDecrypt(renderer);
    this.pageRendererRoleArn = renderer.role?.roleArn;

    const functionUrl = renderer.addFunctionUrl({
      authType: FunctionUrlAuthType.AWS_IAM,
    });
    const origin = FunctionUrlOrigin.withOriginAccessControl(functionUrl);

    // Keyed on the path and the viewer's host (`x-discava-host`, set by the
    // `ForwardHost` function): the renderer writes that host into canonical
    // links, `og:url`, sitemap entries and robots.txt, so each alias needs its
    // own entry. No query or cookies reach the cache key. The renderer's
    // `s-maxage` is honoured, up to five minutes.
    const cachePolicy = new CachePolicy(this, 'PageRendererCachePolicy', {
      minTtl: Duration.seconds(0),
      defaultTtl: Duration.seconds(0),
      maxTtl: Duration.seconds(300),
      headerBehavior: CacheHeaderBehavior.allowList('x-discava-host'),
    });
    const originRequestPolicy = new OriginRequestPolicy(
      this,
      'PageRendererOriginRequestPolicy',
      {
        headerBehavior: OriginRequestHeaderBehavior.allowList('x-discava-host'),
      },
    );
    const forwardHost = new CloudFrontFunction(this, 'ForwardHost', {
      runtime: FunctionRuntime.JS_2_0,
      code: FunctionCode.fromFile({
        filePath: url.fileURLToPath(
          new URL('../../core/forward-host.js', import.meta.url),
        ),
      }),
    });
    for (const pathPattern of PAGE_RENDERER_PATHS) {
      this.cloudFrontDistribution.addBehavior(pathPattern, origin, {
        allowedMethods: AllowedMethods.ALLOW_GET_HEAD,
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy,
        originRequestPolicy,
        responseHeadersPolicy: this.responseHeadersPolicy,
        // Instead of the SPA rewrite, which the default behavior has.
        functionAssociations: [
          {
            function: forwardHost,
            eventType: FunctionEventType.VIEWER_REQUEST,
          },
        ],
      });
    }
  }
}
