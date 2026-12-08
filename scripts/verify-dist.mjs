/*
 * Verifies the production build in dist/: required assets exist, build slots rendered,
 * structured data and GEO/SEO files are valid, no stray OS/source files or CDN links
 * leaked in, and critical glass styles survived minification.
 */
import fs from "node:fs";
import path from "node:path";
import { SOURCE_MEDIA_DIRECTORIES, collectProductionMedia, getPaperSlug, loadContent, repositoryRoot } from "./site-content.mjs";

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

function checkNoStrayOsFiles(directory) {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name);
        if (entry.name === ".DS_Store") {
            problems.push(`Stray OS metadata file leaked into dist: ${path.relative(distRoot, fullPath)}`);
        } else if (entry.isDirectory()) {
            checkNoStrayOsFiles(fullPath);
        }
    }
}

const content = await loadContent();

for (const file of [
    "index.html",
    "404.html",
    "llms.txt",
    "robots.txt",
    "sitemap.xml",
    "icons/favicon.svg",
    "icons/laptop.png",
    "icons/apple-touch-icon.png",
    ...collectProductionMedia(content)
]) {
    requireFile(file);
}

for (const relativePath of ["content", "cv", ...SOURCE_MEDIA_DIRECTORIES]) {
    if (fs.existsSync(path.join(distRoot, relativePath))) {
        problems.push(`Source-only files leaked into production: ${relativePath}`);
    }
}

checkNoStrayOsFiles(distRoot);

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

    if (!builtHtml.includes('class="author-filter"')) {
        problems.push("Built HTML is missing clickable co-author filter links");
    }
    if (/data-author-filter="Ashkan Mirzaei"/i.test(builtHtml)) {
        problems.push("Built HTML should not render Ashkan Mirzaei as a co-author filter link");
    }

    const experienceCount = countOccurrences(builtHtml, /<article class="surface-card timeline-item"/g);
    if (experienceCount !== content.experience.length) {
        problems.push(`Rendered ${experienceCount} timeline items for ${content.experience.length} experience entries`);
    }

    const galleryCount = countOccurrences(builtHtml, /<figure class="gallery-item/g);
    if (galleryCount !== content.gallery.length) {
        problems.push(`Rendered ${galleryCount} gallery items for ${content.gallery.length} gallery videos`);
    }

    const jsonLdMatch = builtHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    if (!jsonLdMatch) {
        problems.push("Missing JSON-LD structured data block in dist/index.html");
    } else {
        try {
            const parsed = JSON.parse(jsonLdMatch[1]);
            const graph = Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [];
            const types = new Set(graph.map((node) => node["@type"]));
            for (const requiredType of ["WebSite", "ProfilePage", "Person", "ItemList", "ScholarlyArticle"]) {
                if (!types.has(requiredType)) {
                    problems.push(`Structured data @graph is missing required type: ${requiredType}`);
                }
            }
            const articles = graph.filter((node) => node["@type"] === "ScholarlyArticle");
            if (articles.length !== content.papers.length) {
                problems.push(`Structured data has ${articles.length} ScholarlyArticle nodes for ${content.papers.length} papers`);
            }
            const articleIds = new Set(articles.map((node) => node["@id"]));
            for (const paper of content.papers) {
                const slug = getPaperSlug(paper);
                if (!builtHtml.includes(`id="${slug}"`)) {
                    problems.push(`Built HTML is missing stable paper anchor id="${slug}"`);
                }
                if (!articleIds.has(`https://ashmrz.github.io/#${slug}`)) {
                    problems.push(`Structured data is missing stable ScholarlyArticle @id for #${slug}`);
                }
            }
        } catch (error) {
            problems.push(`Invalid JSON-LD structured data: ${error.message}`);
        }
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

const llmsPath = path.join(distRoot, "llms.txt");
if (fs.existsSync(llmsPath)) {
    const llmsTxt = fs.readFileSync(llmsPath, "utf8");
    if (!llmsTxt.includes("# Ashkan Mirzaei") || !llmsTxt.includes(`## Publications (${content.papers.length})`)) {
        problems.push("Generated llms.txt is missing expected profile or publication sections");
    }
}

const robotsPath = path.join(distRoot, "robots.txt");
if (fs.existsSync(robotsPath)) {
    const robotsTxt = fs.readFileSync(robotsPath, "utf8");
    if (!robotsTxt.includes("Sitemap: https://ashmrz.github.io/sitemap.xml")) {
        problems.push("Generated robots.txt is missing sitemap reference");
    }
}

const sitemapPath = path.join(distRoot, "sitemap.xml");
if (fs.existsSync(sitemapPath)) {
    const sitemapXml = fs.readFileSync(sitemapPath, "utf8");
    if (!sitemapXml.includes("<loc>https://ashmrz.github.io/</loc>")) {
        problems.push("Generated sitemap.xml is missing root site URL");
    }
}

if (problems.length > 0) {
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
} else {
    console.log("Production artifact verification passed.");
}
