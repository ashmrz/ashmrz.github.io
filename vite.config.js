import { copyFile, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { renderIcon } from "./scripts/icons.mjs";
import { renderExperience, renderGallery, renderPublicationLegend, renderPublications } from "./scripts/render-content.mjs";
import { renderLlmsTxt, renderRobotsTxt, renderSitemapXml, renderStructuredData } from "./scripts/render-seo.mjs";
import { collectProductionMedia, contentDirectory, loadContent, repositoryRoot } from "./scripts/site-content.mjs";

/*
 * index.html marks build-time content with comment slots:
 *   <!--@publications-->      publication cards from content/papers.json
 *   <!--@legend-->            the note explaining the asterisk in author lists, when one is needed
 *   <!--@experience-->        timeline items from content/experience.json
 *   <!--@structured-data-->   linked Schema.org @graph JSON-LD
 *   <!--@year-->              the build year (the browser script keeps it current)
 *   <!--@icon:name extra classes-->   an inline SVG icon from scripts/icons.mjs
 */
const SLOT_PATTERN = /<!--@([a-z-]+)(?::([a-z0-9-]+))?((?:\s+[\w-]+)*)\s*-->/g;

async function renderSlots(html) {
    const content = await loadContent();
    const { papers, experience, gallery } = content;
    const slots = {
        publications: () => renderPublications(papers),
        legend: () => renderPublicationLegend(papers),
        experience: () => renderExperience(experience),
        gallery: () => renderGallery(gallery),
        "structured-data": () => renderStructuredData(content),
        year: () => String(new Date().getFullYear()),
        icon: (name, className) => renderIcon(name, className)
    };

    return html.replace(SLOT_PATTERN, (slot, name, argument, classes) => {
        if (!Object.hasOwn(slots, name)) throw new Error(`Unknown build slot in index.html: ${slot}`);
        return slots[name](argument, classes.trim());
    });
}

function buildGeneratedTextFiles(content) {
    return {
        "/llms.txt": { body: renderLlmsTxt(content), type: "text/plain; charset=utf-8" },
        "/robots.txt": { body: renderRobotsTxt(), type: "text/plain; charset=utf-8" },
        "/sitemap.xml": { body: renderSitemapXml(), type: "application/xml; charset=utf-8" }
    };
}

/** Renders content slots into index.html and serves generated SEO/GEO text endpoints in dev. */
function renderSiteContent() {
    return {
        name: "render-site-content",
        configureServer(server) {
            // Content lives outside the module graph, so reload the page when it changes.
            server.watcher.add(contentDirectory);
            server.watcher.on("change", (file) => {
                if (file.startsWith(contentDirectory)) server.ws.send({ type: "full-reload" });
            });

            server.middlewares.use(async (req, res, next) => {
                const pathname = req.url?.split("?")[0];
                if (pathname !== "/llms.txt" && pathname !== "/robots.txt" && pathname !== "/sitemap.xml") {
                    next();
                    return;
                }

                try {
                    const files = buildGeneratedTextFiles(await loadContent());
                    const entry = files[pathname];
                    res.statusCode = 200;
                    res.setHeader("Content-Type", entry.type);
                    res.end(entry.body);
                } catch (error) {
                    next(error);
                }
            });
        },
        // Runs after Vite's own HTML handling, so the root-relative /media URLs are left untouched.
        transformIndexHtml(html) {
            return renderSlots(html);
        }
    };
}

async function removeStrayOsFiles(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    await Promise.all(entries.map((entry) => {
        const fullPath = path.join(directory, entry.name);
        if (entry.name === ".DS_Store") return rm(fullPath, { force: true });
        if (entry.isDirectory()) return removeStrayOsFiles(fullPath);
        return null;
    }));
}

/** Copies production media and writes build-time GEO/SEO artifacts into dist/. */
function emitProductionAssets() {
    return {
        name: "emit-production-assets",
        apply: "build",
        async closeBundle() {
            const content = await loadContent();
            const assets = collectProductionMedia(content);
            const generatedFiles = buildGeneratedTextFiles(content);
            const distRoot = path.join(repositoryRoot, "dist");

            await Promise.all([
                removeStrayOsFiles(distRoot),
                ...assets.map(async (asset) => {
                    const relativePath = asset.replace(/^\//, "");
                    const destinationPath = path.join(distRoot, relativePath);
                    await mkdir(path.dirname(destinationPath), { recursive: true });
                    await copyFile(path.join(repositoryRoot, relativePath), destinationPath);
                }),
                ...Object.entries(generatedFiles).map(([route, { body }]) => (
                    writeFile(path.join(distRoot, route.slice(1)), body, "utf8")
                ))
            ]);
        }
    };
}

export default defineConfig({
    base: "/",
    plugins: [tailwindcss(), renderSiteContent(), emitProductionAssets()],
    build: {
        outDir: "dist",
        sourcemap: false
    }
});
