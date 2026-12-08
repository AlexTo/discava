<div align="center">
  <h1>🦉 Discava</h1>
  <h3>Teach, learn and grow, on a platform you own.</h3>
  <p>The serverless, AI-native Learning Management System.</p>
  <a href="https://opensource.org/licenses/Apache-2.0">
    <img
      src="https://img.shields.io/badge/License-Apache%202.0-yellowgreen.svg"
      alt="Apache 2.0 License"
    />
  </a>
  <a href="https://codecov.io/github/AlexTo/discava">
    <img
      src="https://codecov.io/github/AlexTo/discava/graph/badge.svg?token=LOOB6GNM8P"
      alt="Codecov coverage"
    />
  </a>
  <a href="https://github.com/AlexTo/discava/actions/workflows/ci.yml">
    <img
      src="https://github.com/AlexTo/discava/actions/workflows/ci.yml/badge.svg"
      alt="CI status"
    />
  </a>
  <a href="https://github.com/AlexTo/discava/commits/main">
    <img
      src="https://img.shields.io/github/commit-activity/w/AlexTo/discava"
      alt="Commit activity"
    />
  </a>
</div>

---

**Discava is a free, open source (Apache 2.0) learning platform designed around AI from the start, and it runs entirely in your own AWS account.** The courses, the learner data and the AI that works with them all stay with you.

- **AI at the core** *(coming soon)*: an assistant built into the learning experience, not bolted on as a plugin.
- **Scales to zero**: fully serverless, so you pay for what you use and next to nothing when no one is learning.
- **Scales up too**: the same deployment grows from your first student to your ten-thousandth, with no servers to manage.
- **Hardened for production**: built on the proven [Nx Plugin for AWS](https://awslabs.github.io/nx-plugin-for-aws), so you start from battle-tested, secure-by-default infrastructure.
- **Sell or share**: publish free or paid courses, approved by an administrator before they go live (on by default, and can be switched off per stage), offer discount codes, and pay instructors their earnings through Stripe.
- **Make it yours**: your logo, icon, name and brand colour across every portal.
- **Teach your way**: video lessons with questions along the way, quizzes and graded assignments.
- **Keep learners moving**: progress tracking, a searchable transcript for every video, and certificates they can share.
- **Works on any screen**: every portal fits a phone and can be used with a keyboard or a screen reader.

> [!IMPORTANT]
> Discava is under active development and is not yet feature complete. Expect breaking changes and rough edges until a stable release is tagged.

## What you get

### 🎓 For learners

- 🔍 Browse a course catalogue by category, or search with suggestions as you type
- 👀 Watch free preview lessons before you enrol
- 💳 Enrol in free courses, or buy paid ones with Stripe Checkout, with a discount code if you have one
- ↩️ Ask for a refund within 14 days if a course isn't for you, as long as you're under halfway through, or leave a free course and keep your progress for later
- 🎬 Adaptive HD video with playback speeds, keyboard shortcuts and auto-generated captions, translated into the course's other languages
- 📜 Read a video's transcript alongside it, search what was said across a course, and jump to that moment
- ❓ Answer questions that pause the video as you watch, see where they are on the timeline, and take a short check when the video ends
- 📝 Quizzes and assignment submissions, with late submissions flagged, and grades and feedback when your work is returned
- 📊 Progress tracking that shows how far you are through each course
- 🏆 Certificates when you meet the course's criteria, with what's still needed shown as you go
- 🔗 Anyone with the link can verify a certificate and see what it assessed, or that it has been revoked
- 💼 Add your certificate to LinkedIn in one click
- ⭐ Rate and review the courses you take
- 💬 Discuss lessons with your instructor and classmates, and get notified of replies and accepted answers
- 🔔 Notifications and 📣 announcements, so you never miss an update

### 📚 For instructors

- 🎬 Build courses from video, text, files, quizzes and assignments, and add questions to a video's timeline
- 📨 When review is on, submit a finished course for review and be notified when an administrator approves it and it goes live, or sends it back with feedback. Withdraw it while it waits, follow its review history, and resubmit a course that was taken down
- ✏️ Keep editing a course after it's published, and give it a public landing page with a preview video and your instructor profile that search engines can find
- 👀 Mark lessons as free previews that anyone can watch before enrolling
- 🌐 Choose the languages your captions are machine-translated into, or upload your own caption file, which always wins
- 👋 Set a prompt in the first lesson to get learners started, and see how many answered it
- 🏆 Choose whether your course awards certificates and what a student must pass to earn one, and revoke or restore a certificate
- 💰 Set a price, and create discount codes, percent or fixed amount, with an expiry and a usage limit
- 🏦 Connect your Stripe account, see your earnings per course after discounts, refunds and the platform fee, and follow each payout
- 📊 An instructor dashboard with enrolment and activity trends, the lessons where learners drop off, and the video questions they miss most
- ✅ Grade assignment submissions from a queue on your home page, return feedback, and get one notification a day when new work comes in
- 💬 Answer lesson discussions and respond to reviews
- 📣 Post announcements to your enrolled learners

### 🛡️ For admins

- 🗂️ Manage the category taxonomy that organises the catalogue
- ✅ Review submitted courses in a queue, oldest first, and read each one as a learner would without enrolling. Approve it to publish it, or send it back with feedback. Approval is refused if the course changed after you read it
- 🏠 See on the admin home how many courses are waiting for review and for how long, and have new submissions emailed to the addresses set for the stage
- 🚫 Take down a live course with a reason, and restore it later. Enrolled learners keep read-only access while it is down
- 🔎 List courses by state, and find one by title within that list
- ⭐ Moderate course reviews from one admin portal
- 🎨 Brand the platform with your logo, icon, name, share image and colour, or reset to the default
- 🏆 Revoke and restore any certificate, with a recorded reason
- 💳 Connect Stripe from the admin portal's Payments page, with no secrets to set by hand

> [!TIP]
> 🤖 **AI built in, not bolted on.** ✨ An AI assistant and personalised learning are part of the core experience, not a paid add-on. Coming soon.

### 🧑‍💻 For developers

Discava is a TypeScript monorepo. It is opinionated by design: one cloud provider, one way to deploy.

- 🐳 Everything runs locally with Docker. No AWS account needed to try it.
- 🚀 One command deploys it to AWS with CDK.
- 🧱 Built with the [Nx Plugin for AWS](https://github.com/awslabs/nx-plugin-for-aws), so every API, portal and stack is scaffolded the same way, following AWS's proven best practices.
- ✅ Well tested.

#### Try it locally

You need Node.js 24, pnpm and Docker running:

```sh
pnpm i
pnpm dev
```

Then open a portal:

| Portal | URL |
| --- | --- |
| Student | http://localhost:4201 |
| Instructor | http://localhost:4200 |
| Admin | http://localhost:4202 |

Sign in as Alice (instructor and student), Bob or Dan (students) or Carol (admin). There are no passwords. Payments work locally too, with a stand-in for Stripe.

The catalogue starts empty. To add a few sample courses while `pnpm dev` is running:

```sh
pnpm nx run @discava/e2e:seed-local-courses
```

[Run Discava locally](https://alexto.github.io/discava/en/guides/getting-started/) has the details, and [DEVELOPMENT.md](DEVELOPMENT.md) covers tests, code style and how changes are made.

## Documentation

The [Discava docs site](https://alexto.github.io/discava/) has:

- [Deploy](https://alexto.github.io/discava/en/deploy/): fork the repository, connect it to your AWS account and let GitHub Actions deploy it
- [Architecture](https://alexto.github.io/discava/en/architecture/): the components, how they sit on AWS and how a request travels through them
- Feature guides for instructors, students and admins
- [Design](https://alexto.github.io/discava/en/design/): how each feature works and the rules it keeps

## License

Apache License 2.0, see [LICENSE](LICENSE).

## Contributing

Discava doesn't accept outside pull requests or issues. Changes come from a strict, automated development pipeline, documented at [AlexTo/agentic-sdlc](https://github.com/AlexTo/agentic-sdlc). Only collaborators can open issues or pull requests: agents act on both, so this keeps prompt injection out of the pipeline.

Ideas, questions and bug reports are welcome in [Discussions](https://github.com/AlexTo/discava/discussions). See [CONTRIBUTING.md](CONTRIBUTING.md) for details.
