# Ashkan Mirzaei's website

Static academic and personal website, built with Vite and Tailwind CSS and deployed to GitHub Pages at <https://ashmrz.github.io/>.

Publications and the experience timeline live in `content/papers.json` and `content/experience.json`. They are rendered into `index.html` at build time, so the deployed page is plain static HTML.

## Local development

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. The page reloads automatically when files under `content/` change. To test the exact production output:

```sh
npm run build
npm run preview
```

## Validation and tests

```sh
npm run check
npm run test:e2e
```

- `npm run check` lints the JavaScript with ESLint, validates `content/papers.json` and `content/experience.json`, builds `dist/`, and verifies that every referenced asset (including WebP posters and AV1/H.264 previews) is present while no source-only files leak into `media/` or `dist/`.
- `npm run test:e2e` runs the Playwright desktop and mobile smoke, layout, search, timeline, and media lightbox tests against the production preview build.

Source-quality and intermediate media are not tracked in git. They live on disk in git-ignored folders; see `AGENTS.md` for their paths and how to restore archived masters from the `media-masters-2026-11` tag.

## Deployment

Pushes to `main` (and manual workflow dispatches) run `.github/workflows/pages.yml`, which runs `npm run check` and `npm run test:e2e` before deploying `dist/` to GitHub Pages.
