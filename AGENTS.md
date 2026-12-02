# Repository guide

## Project overview

- This repository contains Ashkan Mirzaei's static academic and personal website.
- The production website is deployed with GitHub Pages at <https://ashmrz.github.io/>.
- The site is a single static page with no client-side application framework or server runtime. Publications and the experience timeline are rendered into the HTML at build time; the browser modules under `js/` only add interactivity.
- npm manages the build and test dependencies. Vite builds the static site, Tailwind CSS is compiled locally, Poppins is self-hosted, icons are inline SVG, and `minisearch` powers typo-tolerant publication search.

## Repository map

- `index.html`: page structure and static profile, research, education, footer, and lightbox `<dialog>` markup, plus the build slots described below.
- `src/styles.css`: build entry for Tailwind CSS, local Poppins `@font-face` declarations, and `css/style.css`. It lists the files Tailwind scans for class names.
- `css/style.css`: stylesheet manifest importing modular partials (`tokens.css`, `base.css`, `surfaces.css`, `navigation.css`, `sections.css`, `timeline.css`, `publications.css`, and `lightbox.css`).
- `js/script.js`: browser entry point coordinating modular feature scripts (`media-queries.js`, `mesh-background.js`, `liquid-glass.js`, `section-nav.js`, `experience-timeline.js`, and `publications/{index,video,lightbox,search,highlight}.js`).
- `content/papers.json`: publication records rendered in file order.
- `content/experience.json`: experience timeline records.
- `scripts/render-content.mjs`: build-time HTML for publication cards and timeline items.
- `scripts/render-seo.mjs`: build-time Schema.org `@graph` JSON-LD, `/llms.txt`, `/robots.txt`, and `/sitemap.xml` generators.
- `scripts/icons.mjs`: the inline SVG icon registry.
- `scripts/site-content.mjs`: shared content loading and the list of media the production site needs.
- `scripts/validate-content.mjs`, `scripts/verify-dist.mjs`, and `scripts/check-links.mjs`: content validation, production artifact verification, and external link checks.
- `tests/site.spec.js` and `playwright.config.js`: desktop Chromium, desktop WebKit, mobile Playwright E2E, and `@axe-core/playwright` accessibility tests.
- `media/`: only the files the site serves: profile images, 1200×630 Open Graph social card (`og-card.png`), organization logos, poster frames, and optimized publication previews (`web_optimized/` H.264 and matching `av1/` files). The validator rejects anything else here.
- `source-media/` and the two master folders under `media/paper_videos/`: git-ignored, local-only homes for source-quality files (see Content conventions).
- `public/`: static root assets copied to `dist/` (`404.html` and `icons/` SVG, PNG, and Apple Touch icons).
- `package.json`, `vite.config.js`, and `eslint.config.js`: local development, linting, validation, and production build configuration.
- `.github/workflows/`: pull-request CI (`ci.yml`), GitHub Pages build/test/deploy (`pages.yml`), and monthly external link checks (`link-check.yml`).

## Build-time rendering

- `vite.config.js` replaces comment slots in `index.html`, both in `npm run dev` and in the production build: `<!--@publications-->`, `<!--@legend-->`, `<!--@experience-->`, `<!--@structured-data-->`, `<!--@year-->`, and `<!--@icon:name extra-classes -->`, and serves/emits `/llms.txt`, `/robots.txt`, and `/sitemap.xml`.
- Add an icon by registering its outline in `scripts/icons.mjs`, then reference it with an icon slot in `index.html` or with `renderIcon()` in `scripts/render-content.mjs`.
- Keep a space before the closing `-->` of an icon slot that carries classes, so Tailwind sees each class name. A slot cannot be placed inside another HTML comment.
- All content values are HTML-escaped when rendered, so the JSON holds plain text rather than markup.

## Content conventions

- Keep `content/papers.json` ordered newest first. Every paper should provide `title`, `authors`, and `venue`; `abstract`, `media`, `url` (project page), and `paper` are optional. `media_labels` (four strings) captions the quadrants of a 2x2 preview, and `poster` overrides the poster frame derived from the video name.
- An asterisk in `authors` means equal contribution, which the `<!--@legend-->` note under the `Publications` heading explains. When a paper uses its marks differently, give that paper an `authors_note` (for example `"* Core contributors"`); it is shown under the authors.
- Keep `content/experience.json` chronological from oldest to newest. Entries use `title`, `company`, `time`, and `logo`. `logo_bg` sets the logo tile color, `logo_theme: "monochrome"` marks a white single-color logo that is drawn dark on a transparent tile, and a logo with neither gets a dark tile automatically when it is mostly white.
- Use root-relative public asset URLs. Put organization logos in `media/logos/`, H.264 publication videos in `media/paper_videos/web_optimized/`, optional matching AV1 encodes in `media/paper_videos/av1/`, and matching WebP poster frames in `media/paper_posters/` to limit page weight.
- Source-quality and intermediate media are not tracked in git. Keep publication video masters on disk under `media/paper_videos/original_quality/` and `media/paper_videos/reduced_quality/`, and other source files under `source-media/`; all three are git-ignored and must never be referenced from site content. The masters that used to be tracked are preserved at the tag `media-masters-2026-11` and can be restored with `git checkout media-masters-2026-11 -- <path>`.
- Edit biography, education, profile links, and section structure directly in `index.html`.
- Section navigation is generated from each `<section>` element's `id` and heading. Keep section IDs unique and stable.

## Implementation conventions

- Preserve the browser-native ES module approach unless a requested change clearly requires new tooling. Render content at build time and keep the modules under `js/` for behavior only.
- Follow the existing formatting: four-space indentation in HTML, CSS, and JavaScript; two-space indentation in JSON; camelCase JavaScript names; and semicolons.
- The site has a single light theme. Reuse the CSS custom properties in `css/tokens.css`, and check changes at the mobile breakpoints and with reduced-motion and reduced-transparency preferences.
- Preserve publication-media lazy loading and root-relative compatibility with the GitHub Pages user-site URL.
- Attach event listeners in `js/` modules rather than using inline `on...` attributes, and escape every content value that `scripts/render-content.mjs` writes into markup.

## Local development and validation

Install the locked dependencies and start Vite from the repository root:

```sh
npm ci
npm run dev
```

Use the local URL printed by Vite. Do not rely on opening `index.html` with a `file://` URL.

Before finishing a change, run the full check and end-to-end test suite:

```sh
npm run check
npm run test:e2e
```

For user-facing changes, also inspect desktop and mobile layouts, publication search, abstract expansion, media loading and lightbox previews, external links, and the browser console/network panel for errors.

## Required review and release workflow

- After every change to the website, serve it locally with `npm run dev` or serve the production build with `npm run preview`.
- Ask Ashkan to test the locally deployed website and confirm that it looks and behaves correctly.
- Do not commit or push the website change until Ashkan has provided that confirmation. After confirmation, commit and push the approved change.
- Keep the website a static HTML site that remains deployable through GitHub Pages. Do not introduce a server-side runtime or a build requirement that is incompatible with GitHub Pages.

## GitHub Pages deployment

- This website is deployed on GitHub Pages. Pushes to `main` and manual workflow dispatches run `.github/workflows/pages.yml`.
- The workflow installs the locked npm dependencies, runs `npm run check` and `npm run test:e2e`, uploads `dist/`, and deploys it to the `github-pages` environment.
- Vite copies only media referenced by the content data plus required profile assets into `dist/`. Source-quality media is untracked, so it never reaches the workflow, and the production artifact verifier still checks that none of it is deployed.
- Prefer a fast-start H.264 asset in `media/paper_videos/web_optimized/` with a matching AV1 encode in `media/paper_videos/av1/` and WebP poster in `media/paper_posters/`.
- Changes merged or pushed to `main` can affect the live site, so treat `package-lock.json`, `vite.config.js`, and `.github/workflows/pages.yml` as production configuration.
- Pin every GitHub Action to a full commit SHA with its exact version in a trailing comment (for example `# v7.0.1`), and pin npm packages to exact versions, so Dependabot updates stay reviewable.
