/*
 * Verifies the production build in dist/: required assets exist, build slots rendered,
 * source-only or CDN dependencies did not slip in, and critical glass styles survived minification.
 */
import fs from "node:fs";
import path from "node:path";
import { SOURCE_MEDIA_DIRECTORIES, collectProductionMedia, loadContent, repositoryRoot } from "./site-content.mjs";

const distRoot = path.join(repositoryRoot, "dist");
const problems = [];

const DISALLOWED_HOSTS = [
    "cdn.tailwindcss.com",
    "cdnjs.cloudflare.com/ajax/libs/font-awesome",
    "fonts.googleapis.com",
    "fonts.gstatic.com"
];

function requireFile(relativePath) {
    const absolutePath = path.join(distRoot, relativePath.replace(/^\//, ""));
    if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) {
        problems.push(`Missing production file: ${relativePath}`);
    }
}

function countOccurrences(text, pattern) {
    return (text.match(pattern) ?? []).length;
}

const content = await loadContent();

for (const file of ["index.html", "icons/laptop.png", ...collectProductionMedia(content)]) {
    requireFile(file);
}

for (const relativePath of ["content", ...SOURCE_MEDIA_DIRECTORIES]) {
    if (fs.existsSync(path.join(distRoot, relativePath))) {
        problems.push(`Source-only files leaked into production: ${relativePath}`);
    }
}

const builtHtmlPath = path.join(distRoot, "index.html");
if (fs.existsSync(builtHtmlPath)) {
    const builtHtml = fs.readFileSync(builtHtmlPath, "utf8");

    for (const host of DISALLOWED_HOSTS) {
        if (builtHtml.includes(host)) {
            problems.push(`Runtime CDN dependency remains in HTML: ${host}`);
        }
    }

    if (builtHtml.includes("<!--@")) {
        problems.push("An unrendered build slot remains in index.html");
    }

    const publicationCount = countOccurrences(builtHtml, /<article class="surface-card publication-card/g);
    if (publicationCount !== content.papers.length) {
        problems.push(`Rendered ${publicationCount} publication cards for ${content.papers.length} papers`);
    }

    const experienceCount = countOccurrences(builtHtml, /<article class="surface-card timeline-item"/g);
    if (experienceCount !== content.experience.length) {
        problems.push(`Rendered ${experienceCount} timeline items for ${content.experience.length} experience entries`);
    }

    const stylesheetPaths = [...builtHtml.matchAll(/<link[^>]+href="([^"]+\.css)"/g)]
        .map((match) => match[1].replace(/^\//, ""));

    for (const stylesheetPath of stylesheetPaths) {
        const absolutePath = path.join(distRoot, stylesheetPath);
        if (!fs.existsSync(absolutePath)) continue;

        // CSS minifiers have previously stripped one of the two backdrop-filter declarations.
        const builtCss = fs.readFileSync(absolutePath, "utf8");
        const navGlassRule = [...builtCss.matchAll(/\.nav-list\s*\{([^}]*)\}/g)]
            .map((match) => match[1])
            .find((rule) => rule.includes("--nav-menu-bg"));

        if (!navGlassRule) {
            problems.push("Production navigation glass rule is missing");
            continue;
        }

        if (!/(?:^|;)\s*backdrop-filter\s*:\s*blur/.test(navGlassRule)) {
            problems.push("Production navigation glass is missing the standard backdrop-filter");
        }

        if (!/(?:^|;)\s*-webkit-backdrop-filter\s*:\s*blur/.test(navGlassRule)) {
            problems.push("Production navigation glass is missing the WebKit backdrop-filter");
        }
    }
}

if (problems.length > 0) {
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
} else {
    console.log("Production artifact verification passed.");
}
