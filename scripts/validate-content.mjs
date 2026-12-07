/*
 * Validates content/papers.json and content/experience.json before every build:
 * required fields, asset paths, link protocols, and ordering. Also checks that media/
 * holds only files the site serves.
 */
import fs from "node:fs";
import path from "node:path";
import { EDUCATION_ASSETS, PROFILE_ASSETS, RESERVED_PAPER_SLUGS, SOURCE_MEDIA_DIRECTORIES, collectProductionMedia, getAv1Path, getGalleryAv1Path, getGalleryPosterPath, getPaperSlug, getPosterPath, isVideo, loadContent, repositoryRoot } from "./site-content.mjs";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const publicRoot = path.join(repositoryRoot, "public");
const problems = [];

function requireNonEmptyString(record, field, location) {
    if (typeof record[field] !== "string" || record[field].trim() === "") {
        problems.push(`${location}: ${field} must be a non-empty string`);
    }
}

function validateOptionalString(record, field, location) {
    if (record[field] !== undefined && (typeof record[field] !== "string" || record[field].trim() === "")) {
        problems.push(`${location}: ${field} must be a non-empty string when present`);
    }
}

function validateHttpsUrl(value, location) {
    if (value === undefined) return;

    try {
        if (new URL(value).protocol !== "https:") problems.push(`${location}: URL must use HTTPS`);
    } catch {
        problems.push(`${location}: URL is invalid`);
    }
}

function validateAsset(value, location) {
    if (value === undefined || value === null) return;

    if (typeof value !== "string" || value.includes("\\") || value.split("/").includes("..") || !/^\/(media|icons)\//.test(value)) {
        problems.push(`${location}: asset path must be root-relative under /media/ or /icons/`);
        return;
    }

    // /media/ files live at the repository root; /icons/ files are served from public/.
    const assetRoot = value.startsWith("/media/") ? repositoryRoot : publicRoot;
    if (!fs.existsSync(path.join(assetRoot, value.slice(1)))) {
        problems.push(`${location}: referenced asset does not exist (${value})`);
    }
}

function validatePapers(papers) {
    const titles = new Set();
    const slugs = new Set();
    let previousYear = Number.POSITIVE_INFINITY;

    papers.forEach((paper, index) => {
        const location = `content/papers.json paper ${index + 1}`;
        ["title", "authors", "venue"].forEach((field) => requireNonEmptyString(paper, field, location));
        ["slug", "abstract", "authors_note", "media", "poster", "url", "paper"].forEach((field) => validateOptionalString(paper, field, location));

        if (typeof paper.title === "string") {
            if (titles.has(paper.title)) problems.push(`${location}: duplicate title (${paper.title})`);
            titles.add(paper.title);
        }

        const slug = getPaperSlug(paper);
        if (!SLUG_PATTERN.test(slug)) {
            problems.push(`${location}: resolved slug must be lowercase alphanumeric hyphen-separated (${slug})`);
        } else if (RESERVED_PAPER_SLUGS.has(slug)) {
            problems.push(`${location}: slug collides with a reserved page ID (${slug})`);
        } else if (slugs.has(slug)) {
            problems.push(`${location}: duplicate slug (${slug})`);
        } else {
            slugs.add(slug);
        }

        validateAsset(paper.media, `${location} media`);
        validateAsset(getAv1Path(paper), `${location} av1`);
        validateAsset(getPosterPath(paper), `${location} poster`);
        validateHttpsUrl(paper.url, `${location} url`);
        validateHttpsUrl(paper.paper, `${location} paper`);

        if (isVideo(paper.media) && !paper.media.startsWith("/media/paper_videos/web_optimized/")) {
            problems.push(`${location}: video previews must use /media/paper_videos/web_optimized/`);
        }

        if (paper.media_labels !== undefined) {
            const labels = paper.media_labels;
            const isValid = Array.isArray(labels) && labels.length === 4 && labels.every((label) => typeof label === "string" && label.trim() !== "");
            if (!isValid) problems.push(`${location}: media_labels must be four non-empty strings (one per quadrant)`);
        }

        const yearMatch = typeof paper.venue === "string" ? paper.venue.match(/20\d{2}/) : null;
        if (yearMatch) {
            const year = Number(yearMatch[0]);
            if (year > previousYear) problems.push(`${location}: papers must remain newest first`);
            previousYear = year;
        }
    });
}

function validateExperience(experience) {
    let previousStartYear = Number.NEGATIVE_INFINITY;

    experience.forEach((item, index) => {
        const location = `content/experience.json item ${index + 1}`;
        ["title", "company", "time", "logo"].forEach((field) => requireNonEmptyString(item, field, location));
        validateOptionalString(item, "logo_bg", location);
        validateAsset(item.logo, `${location} logo`);

        if (item.logo_theme !== undefined && item.logo_theme !== "monochrome") {
            problems.push(`${location}: logo_theme must be "monochrome" when present`);
        }

        if (item.logo_size !== undefined && item.logo_size !== "inset") {
            problems.push(`${location}: logo_size must be "inset" when present`);
        }

        const yearMatch = typeof item.time === "string" ? item.time.match(/20\d{2}/) : null;
        if (yearMatch) {
            const startYear = Number(yearMatch[0]);
            if (startYear < previousStartYear) problems.push(`${location}: experience must remain oldest first`);
            previousStartYear = startYear;
        }
    });
}

function validateGallery(gallery) {
    const mediaPaths = new Set();

    gallery.forEach((item, index) => {
        const location = `content/gallery.json video ${index + 1}`;
        requireNonEmptyString(item, "media", location);
        ["poster", "alt", "title"].forEach((field) => validateOptionalString(item, field, location));

        if (typeof item.media === "string") {
            if (mediaPaths.has(item.media)) problems.push(`${location}: duplicate media (${item.media})`);
            mediaPaths.add(item.media);

            if (!isVideo(item.media)) {
                problems.push(`${location}: gallery items must reference a video file`);
            } else if (!item.media.startsWith("/media/gallery/web_optimized/")) {
                problems.push(`${location}: gallery videos must use /media/gallery/web_optimized/`);
            }
        }

        validateAsset(item.media, `${location} media`);
        validateAsset(getGalleryAv1Path(item), `${location} av1`);
        validateAsset(getGalleryPosterPath(item), `${location} poster`);
    });
}

/**
 * Keeps the repository lean: every file under media/ must be served by the site.
 * Masters and other source files belong in the git-ignored source-media folders.
 */
function validateMediaDirectory(servedAssets) {
    const served = new Set(servedAssets.map((asset) => asset.slice(1)));
    const pending = ["media"];

    while (pending.length > 0) {
        const directory = pending.pop();

        for (const entry of fs.readdirSync(path.join(repositoryRoot, directory), { withFileTypes: true })) {
            const relativePath = `${directory}/${entry.name}`;
            if (entry.name.startsWith(".") || SOURCE_MEDIA_DIRECTORIES.includes(relativePath)) continue;

            if (entry.isDirectory()) {
                pending.push(relativePath);
            } else if (!served.has(relativePath)) {
                problems.push(`${relativePath}: not referenced by the site; remove it or move it to source-media/`);
            }
        }
    }
}

const { papers, experience, gallery } = await loadContent();

if (Array.isArray(papers)) {
    validatePapers(papers);
} else {
    problems.push("content/papers.json: papers must be an array");
}

if (Array.isArray(experience)) {
    validateExperience(experience);
} else {
    problems.push("content/experience.json: experience must be an array");
}

if (Array.isArray(gallery)) {
    validateGallery(gallery);
} else {
    problems.push("content/gallery.json: videos must be an array");
}

PROFILE_ASSETS.forEach((asset) => validateAsset(asset, "profile asset"));
EDUCATION_ASSETS.forEach((asset) => validateAsset(asset, "education asset"));

if (Array.isArray(papers) && Array.isArray(experience) && Array.isArray(gallery)) {
    validateMediaDirectory(collectProductionMedia({ papers, experience, gallery }));
}

if (problems.length > 0) {
    problems.forEach((problem) => console.error(`- ${problem}`));
    process.exitCode = 1;
} else {
    console.log(`Content validation passed: ${papers.length} papers, ${experience.length} experience entries, and ${gallery.length} gallery videos.`);
}
