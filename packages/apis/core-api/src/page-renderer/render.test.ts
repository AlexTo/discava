/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { resolveBrand } from '@discava/common-branding/brand';
import { describe, expect, it } from 'vitest';
import type { PageContext } from './page.js';
import { renderCertificatePage } from './render-certificate.js';
import { renderCoursePage } from './render-course.js';
import { renderProfilePage } from './render-profile.js';

const HOSTILE = '</script><script>alert(1)</script>"\'&';

const context = (allowIndexing: boolean): PageContext => ({
  host: 'learn.example.com',
  allowIndexing,
  mediaUrl: (key) => (key ? `https://media.example.com/${key}` : undefined),
  defaultImageUrl: 'https://learn.example.com/og-default.png',
  brand: resolveBrand(undefined, undefined),
});

const fullCourse = {
  courseId: 'c1',
  title: 'Intro to Rust',
  description: 'First paragraph.\n\nSecond paragraph.',
  status: 'published' as const,
  imageKey: 'courses/c1/image/x.jpg',
  priceAmount: 1999,
  priceCurrency: 'USD',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  learningOutcomes: ['Write safe code'],
  requirements: ['A laptop'],
  level: 'beginner',
  language: 'en',
  durationHours: 4,
  category: { slug: 'programming', name: 'Programming' },
  instructors: [
    { handle: 'Ada', displayName: 'Ada Lovelace', headline: 'Pioneer' },
  ],
  modules: [
    {
      moduleId: 'm1',
      courseId: 'c1',
      title: 'Basics',
      order: 1,
      createdAt: '',
      updatedAt: '',
      lessons: [
        {
          lessonId: 'l1',
          moduleId: 'm1',
          courseId: 'c1',
          title: 'Ownership',
          kind: 'lesson' as const,
          freePreview: false,
          order: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
    },
  ],
};

const reviews = {
  items: [
    {
      reviewerName: 'Sam',
      rating: 5,
      text: 'Great',
      createdAt: '2026-02-01T00:00:00.000Z',
      response: {
        text: 'Thanks Sam',
        byName: 'Prof. Grace',
        at: '2026-02-02T00:00:00.000Z',
      },
    },
  ],
  cursor: null,
};

describe('renderCoursePage', () => {
  it('renders a full course', () => {
    const page = renderCoursePage(context(true), {
      course: fullCourse,
      summary: {
        count: 1,
        average: 5,
        stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 },
      },
      reviews,
    });
    expect(page.head).toContain('<title>Intro to Rust | Discava</title>');
    expect(page.head).toContain(
      '<link rel="canonical" href="https://learn.example.com/learn/c1" />',
    );
    expect(page.head).toContain('property="og:title"');
    expect(page.head).toContain('name="twitter:card"');
    expect(page.head).toContain(
      'content="https://media.example.com/courses/c1/image/x.jpg"',
    );
    expect(page.head).not.toContain('noindex');
    expect(page.head).toContain('"@type":"Course"');
    expect(page.head).toContain('"aggregateRating"');
    expect(page.root).toContain('<h1');
    expect(page.root).toContain('Write safe code');
    expect(page.root).toContain('A laptop');
    expect(page.root).toContain('Ownership');
    expect(page.root).toContain('href="/instructors/ada"');
    expect(page.root).toContain('Sam');
    expect(page.root).toContain('Beginner');
    expect(page.root).toContain('English');
    expect(page.root).not.toContain('>beginner<');
    expect(page.root).toContain('Response from Prof. Grace');
    expect(page.root).toContain('Thanks Sam');
    expect(JSON.parse(page.pageData)).toHaveProperty('course.publicView');
    expect(JSON.parse(page.pageData)).toHaveProperty('review.summary');
    expect(JSON.parse(page.pageData)).toHaveProperty('review.list');
  });

  it('says "1 hour" for a one-hour course and "hours" otherwise', () => {
    const render = (durationHours: number) =>
      renderCoursePage(context(true), {
        course: { ...fullCourse, durationHours },
        summary: { count: 0, stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
        reviews: { items: [], cursor: null },
      }).root;
    expect(render(1)).toContain('1 hour');
    expect(render(1)).not.toContain('1 hours');
    expect(render(4)).toContain('4 hours');
  });

  it('links and labels a free preview lesson, and only that lesson', () => {
    const [lesson] = fullCourse.modules[0]!.lessons;
    const page = renderCoursePage(context(true), {
      course: {
        ...fullCourse,
        modules: [
          {
            ...fullCourse.modules[0]!,
            lessons: [
              { ...lesson!, lessonId: 'l1', title: 'Ownership' },
              {
                ...lesson!,
                lessonId: 'l2',
                title: 'Borrowing',
                freePreview: true,
              },
            ],
          },
        ],
      },
      summary: { count: 0, stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
      reviews: { items: [], cursor: null },
    });
    expect(page.root).toMatch(
      /<a href="\/learn\/c1\/preview\/l2" [^>]*>Borrowing<\/a><\/span><span [^>]*>Free preview<\/span><\/li>/,
    );
    expect(page.root).toMatch(/<span [^>]*>Ownership<\/span><\/span><\/li>/);
    expect(page.root.match(/Free preview/g)).toHaveLength(1);
    expect(page.root.match(/\/preview\//g)).toHaveLength(1);
  });

  it('escapes a hostile title and hostile IDs inside the preview link', () => {
    const [lesson] = fullCourse.modules[0]!.lessons;
    const page = renderCoursePage(context(true), {
      course: {
        ...fullCourse,
        courseId: HOSTILE,
        modules: [
          {
            ...fullCourse.modules[0]!,
            lessons: [
              {
                ...lesson!,
                lessonId: HOSTILE,
                title: HOSTILE,
                freePreview: true,
              },
            ],
          },
        ],
      },
      summary: { count: 0, stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
      reviews: { items: [], cursor: null },
    });
    expect(page.root).not.toContain('<script>alert');
    expect(page.root).not.toContain('alert(1)</script><');
    expect(page.root).toContain('&lt;/script&gt;');
    expect(page.root).toMatch(/href="\/learn\/[^"<>]*\/preview\/[^"<>]*"/);
  });

  it('renders a bare course without rating, image or sections', () => {
    const page = renderCoursePage(context(false), {
      course: {
        ...fullCourse,
        description: undefined,
        imageKey: undefined,
        learningOutcomes: [],
        requirements: [],
        level: undefined,
        language: undefined,
        durationHours: undefined,
        category: undefined,
        instructors: [],
        modules: [],
        priceAmount: 0,
      },
      summary: { count: 0, stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
      reviews: { items: [], cursor: null },
    });
    expect(page.head).toContain('<meta name="robots" content="noindex" />');
    expect(page.head).not.toContain('aggregateRating');
    expect(page.head).toContain('https://learn.example.com/og-default.png');
    expect(page.root).not.toContain("What you'll learn");
    expect(page.root).not.toContain('Requirements');
    expect(page.root).toContain('Free');
  });

  it('draws the portal header: top bar, breadcrumbs, price, enrol button and key facts', () => {
    const summary = { count: 0, stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } };
    const priced = renderCoursePage(context(true), {
      course: {
        ...fullCourse,
        refundWindowDays: 14,
        refundProgressLimitPercent: 50,
        preview: { durationSeconds: 95 },
      },
      summary,
      reviews: { items: [], cursor: null },
    }).root;
    expect(priced).toContain('role="search"');
    expect(priced).toContain('href="/signin"');
    expect(priced).toContain('aria-label="breadcrumb"');
    expect(priced).toContain('$19.99');
    expect(priced).toContain('14-day refund');
    expect(priced).toContain('Sign in to buy');
    expect(priced).toContain('Preview this course · 1:35');
    expect(priced).toContain('Estimated time');
    expect(priced).toContain('href="/learn/c1#modules"');

    const free = renderCoursePage(context(true), {
      course: { ...fullCourse, priceAmount: 0, imageKey: undefined },
      summary,
      reviews: { items: [], cursor: null },
    }).root;
    expect(free).toContain('Enrol now');
    expect(free).not.toContain('refund');
    expect(free).toContain('aspect-video');
    expect(free).not.toContain('<img src="https://media');
  });

  it('shows initials for a profile without a photo', () => {
    const page = renderProfilePage(context(true), {
      handle: 'ada',
      displayName: 'Ada Lovelace',
      courses: [],
    });
    expect(page.root).toContain('>AL<');
    expect(page.root).toContain('aria-label="breadcrumb"');
  });

  it("draws the profile's courses as the portal's cards", () => {
    const page = renderProfilePage(context(true), {
      handle: 'ada',
      displayName: 'Ada Lovelace',
      courses: [
        { courseId: 'c1', title: 'Engines', ratingCount: 0 },
        {
          courseId: 'c2',
          title: 'Notes',
          imageKey: 'courses/c2.jpg',
          ratingAverage: 4.25,
          ratingCount: 3,
        },
      ],
    }).root;
    expect(page).toContain('grid gap-6 sm:grid-cols-2 lg:grid-cols-3');
    expect(page.match(/Learn more/g)).toHaveLength(2);
    expect(page).toContain('href="/learn/c1"');
    expect(page).toContain('No ratings yet');
    expect(page).toContain('>4.3<');
    expect(page).toContain('(3 ratings)');
    expect(page).toContain('courses/c2.jpg');
    expect(page).toContain(
      'aspect-video w-full items-center justify-center bg-muted',
    );
  });

  it("draws the course's modules as the portal's cards, first one open", () => {
    const [module] = fullCourse.modules;
    const page = renderCoursePage(context(true), {
      course: {
        ...fullCourse,
        modules: [
          module!,
          {
            ...module!,
            moduleId: 'm2',
            title: 'Traits',
            lessons: [
              {
                ...module!.lessons[0]!,
                lessonId: 'l9',
                title: 'Dispatch',
                kind: 'assignment',
              },
            ],
          },
          { ...module!, moduleId: 'm3', title: 'Empty', lessons: [] },
        ],
      },
      summary: { count: 0, stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
      reviews: { items: [], cursor: null },
    }).root;
    expect(page).toContain('There are 3 modules in this course');
    expect(page).toContain('Module 2 &middot; 1 lesson');
    expect(page).toContain('aria-expanded="true"');
    expect(page.match(/aria-expanded="false"/g)).toHaveLength(2);
    // A closed module keeps its lessons for crawlers.
    expect(page).toMatch(/<div class="border-t p-0" hidden>.*Dispatch/);
    expect(page).toContain('Assignment</span>');
    expect(page).toContain('No lessons yet.');

    const single = renderCoursePage(context(true), {
      course: { ...fullCourse, modules: [module!] },
      summary: { count: 0, stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
      reviews: { items: [], cursor: null },
    }).root;
    expect(single).toContain('There is 1 module in this course');

    const none = renderCoursePage(context(true), {
      course: { ...fullCourse, modules: [] },
      summary: { count: 0, stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
      reviews: { items: [], cursor: null },
    }).root;
    expect(none).toContain('Content is on its way');
  });

  it('escapes a hostile string in every field', () => {
    const page = renderCoursePage(context(true), {
      course: {
        ...fullCourse,
        title: HOSTILE,
        description: HOSTILE,
        learningOutcomes: [HOSTILE],
        requirements: [HOSTILE],
        level: HOSTILE,
        language: HOSTILE,
        category: { slug: 's', name: HOSTILE },
        instructors: [
          { handle: 'ada', displayName: HOSTILE, headline: HOSTILE },
        ],
        modules: [
          {
            ...fullCourse.modules[0]!,
            title: HOSTILE,
            lessons: [
              { ...fullCourse.modules[0]!.lessons[0]!, title: HOSTILE },
            ],
          },
        ],
      },
      summary: {
        count: 1,
        average: 5,
        stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 },
      },
      reviews: {
        items: [{ ...reviews.items[0]!, reviewerName: HOSTILE, text: HOSTILE }],
        cursor: null,
      },
    });
    const all = `${page.head}${page.root}${page.pageData}`;
    expect(all).not.toContain('<script>alert');
    expect(all).not.toContain('alert(1)</script><');
    // The only script tags are our own.
    expect(all.match(/<script/g)).toHaveLength(1);
    expect(all.match(/<\/script>/g)).toHaveLength(1);
    expect(page.pageData).not.toMatch(/[<>&]/);
  });
});

describe('renderProfilePage', () => {
  const profile = {
    handle: 'Ada',
    displayName: 'Ada Lovelace',
    headline: 'Pioneer',
    bio: 'One.\n\nTwo.',
    courses: [{ courseId: 'c1', title: 'Intro to Rust', ratingCount: 0 }],
  };

  it('renders a profile with a lower-case canonical', () => {
    const page = renderProfilePage(context(true), profile);
    expect(page.head).toContain('<title>Ada Lovelace | Discava</title>');
    expect(page.head).toContain(
      'href="https://learn.example.com/instructors/ada"',
    );
    expect(page.head).toContain('"@type":"ProfilePage"');
    expect(page.root).toContain('<h1');
    expect(page.root).toContain('href="/learn/c1"');
    expect(JSON.parse(page.pageData)).toHaveProperty(
      'instructorProfile.publicView',
    );
  });

  it('escapes a hostile string in every field', () => {
    const page = renderProfilePage(context(true), {
      handle: 'ada',
      displayName: HOSTILE,
      headline: HOSTILE,
      bio: HOSTILE,
      courses: [{ courseId: 'c1', title: HOSTILE, ratingCount: 0 }],
    });
    const all = `${page.head}${page.root}${page.pageData}`;
    expect(all.match(/<script/g)).toHaveLength(1);
    expect(all).not.toContain('<script>alert');
  });
});

describe('the brand in a rendered page', () => {
  const brand = resolveBrand(
    {
      name: 'Acme <&> "Academy"',
      showNameBesideLogo: true,
      colour: null,
      logoKey: null,
      iconKey: null,
      shareImageKey:
        'brand/share-image/0193a5c8-7b1e-7a3c-9d2f-1e4b6c8a0f12.png',
    },
    'https://media.example.com/',
  );
  const SHARE =
    'https://media.example.com/brand/share-image/0193a5c8-7b1e-7a3c-9d2f-1e4b6c8a0f12.png';
  const acme = (): PageContext => ({ ...context(true), brand });
  const ESCAPED = 'Acme &lt;&amp;&gt; &quot;Academy&quot;';
  const profile = {
    handle: 'ada',
    displayName: 'Ada Lovelace',
    courses: [{ courseId: 'c1', title: 'Intro to Rust', ratingCount: 0 }],
  };

  it('uses the name, escaped, in the course title, texts and provider', () => {
    const page = renderCoursePage(acme(), {
      course: { ...fullCourse, description: undefined, learningOutcomes: [] },
      summary: { count: 0, average: undefined },
      reviews: { items: [], cursor: null },
    } as never);
    expect(page.head).toContain(`<title>Intro to Rust | ${ESCAPED}</title>`);
    expect(page.head).toContain(`a course on ${ESCAPED}.`);
    expect(page.head).toContain(`og:site_name" content="${ESCAPED}"`);
    expect(page.head).not.toContain('Discava');
    expect(page.head).toContain(
      '"provider":{"@type":"Organization","name":"Acme <&> \\"Academy\\""}'.replace(
        /<|>|&/g,
        (c) =>
          ({ '<': '\\u003c', '>': '\\u003e', '&': '\\u0026' })[c] as string,
      ),
    );
  });

  it('keeps a course’s own cover over the share image', () => {
    const page = renderCoursePage(acme(), {
      course: fullCourse,
      summary: { count: 0, average: undefined },
      reviews: { items: [], cursor: null },
    } as never);
    expect(page.head).toContain(
      'og:image" content="https://media.example.com/courses/c1/image/x.jpg"',
    );
    expect(page.head).not.toContain(SHARE);
  });

  it('gives a profile without a photo the share image, and with one its photo', () => {
    expect(renderProfilePage(acme(), profile).head).toContain(
      `og:image" content="${SHARE}"`,
    );
    expect(
      renderProfilePage(acme(), { ...profile, photoKey: 'p/a.jpg' }).head,
    ).toContain('og:image" content="https://media.example.com/p/a.jpg"');
    expect(renderProfilePage(acme(), profile).head).toContain(`on ${ESCAPED}.`);
  });

  it('names the brand as the certificate’s issuer', () => {
    const page = renderCertificatePage(acme(), {
      status: 'valid',
      statement: [],
      certificateId: 'ABCD-EFGH-JKMN-PQRS',
      learnerName: 'Sam',
      courseTitle: 'Rust',
      completedAt: '2026-11-19T23:30:00.000Z',
      completedOn: '19 November 2026',
    } as never);
    expect(page.head).toContain(`Issued by ${ESCAPED}.`);
  });
});

describe('renderCertificatePage', () => {
  const certificate = {
    status: 'valid' as const,
    statement: ['Completed all items.'],
    certificateId: 'ABCD-EFGH-JKMN-PQRS',
    learnerName: 'Sam <b> "Q" & Co',
    courseTitle: 'Rust <i> & "Go"',
    completedAt: '2026-11-19T23:30:00.000Z',
    completedOn: '19 November 2026',
  };

  it('has the social card, a noindex tag and no structured data', () => {
    const page = renderCertificatePage(context(true), certificate);
    expect(page.root).toBe('');
    expect(page.head).toContain('<meta name="robots" content="noindex" />');
    expect(page.head).not.toContain('ld+json');
    expect(page.head).toContain(
      '<link rel="canonical" href="https://learn.example.com/certificates/ABCD-EFGH-JKMN-PQRS" />',
    );
    expect(page.head).toContain(
      'content="Certificate of completion, 19 November 2026. Issued by Discava. Certificate ID ABCD-EFGH-JKMN-PQRS."',
    );
    expect(page.head).toContain(
      '<meta property="og:image" content="https://learn.example.com/og-default.png" />',
    );
    expect(page.head).toContain(
      '<meta property="og:type" content="website" />',
    );
  });

  it('previews a revoked certificate with its ID alone', () => {
    const { head } = renderCertificatePage(context(true), {
      status: 'revoked',
      certificateId: 'ABCD-EFGH-JKMN-PQRS',
      revokedAt: '2026-11-20T00:00:00.000Z',
      revokedOn: '20 November 2026',
    });
    expect(head).toContain('Certificate revoked');
    expect(head).toContain('Certificate ID ABCD-EFGH-JKMN-PQRS');
    expect(head).toContain('<meta name="robots" content="noindex" />');
    expect(head).not.toContain('completed');
  });

  it('escapes the learner name and the course title', () => {
    const { head } = renderCertificatePage(context(true), certificate);
    expect(head).toContain(
      'Sam &lt;b&gt; &quot;Q&quot; &amp; Co completed Rust &lt;i&gt; &amp; &quot;Go&quot; | Discava',
    );
    expect(head).not.toContain('<b>');
    expect(head).not.toContain('<i>');
  });
});
