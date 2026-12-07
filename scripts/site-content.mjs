/*
 * Shared access to the site content data. Used by the Vite build, the content validator,
 * and the production artifact verifier so they agree on what the site references.
 */
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const contentDirectory = path.join(repositoryRoot, "content");

/** Profile portrait, PNG fallback, and 1200x630 Open Graph social card. */
export const PROFILE_ASSETS = [
    "/media/profile.webp",
    "/media/profile_280.png",
    "/media/og-card.png"
];

/** University logos referenced directly by the static Education section in index.html. */
export const EDUCATION_ASSETS = [
    "/media/logos/uoft.webp",
    "/media/logos/sharif.svg"
];

/**
 * Folders for source-quality and intermediate media. They are git-ignored: the files stay
 * on disk for re-encoding but are never tracked, referenced by content, or deployed.
 */
export const SOURCE_MEDIA_DIRECTORIES = [
    "media/paper_videos/original_quality",
    "media/paper_videos/reduced_quality",
    "source-media"
];

const VIDEO_EXTENSION = /\.(mp4|webm|mov)$/i;

/** Static DOM IDs that generated paper slugs must never collide with. */
export const RESERVED_PAPER_SLUGS = new Set([
    "bg-mesh",
    "section-nav",
    "nav-current",
    "current-section-name",
    "nav-list",
    "home",
    "research",
    "experience",
    "timeline-controls",
    "timeline-shell",
    "timeline-container",
    "timeline",
    "education",
    "publications",
    "search-dock",
    "search-field",
    "search-ghost",
    "publicationSearch",
    "publication-search-clear-inline",
    "search-suggestions",
    "publication-search-status",
    "publications-container",
    "publication-empty",
    "publication-empty-term",
    "publication-empty-suggestions",
    "publication-search-clear",
    "gallery",
    "gallery-controls",
    "gallery-shell",
    "gallery-scroll",
    "gallery-feed",
    "current-year"
]);

/**
 * Returns a stable, URL-safe anchor slug for a publication: the explicit `slug` field
 * when provided, or a slug derived from the title's short prefix before `:` (or full title).
 */
export function getPaperSlug(paper) {
    if (typeof paper?.slug === "string" && paper.slug.trim() !== "") {
        return paper.slug.trim();
    }

    const title = typeof paper?.title === "string" ? paper.title.trim() : "";
    const colonIndex = title.indexOf(":");
    const base = colonIndex >= 2 ? title.slice(0, colonIndex) : title;

    return base
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

async function readContentFile(filename) {
    return JSON.parse(await readFile(path.join(contentDirectory, filename), "utf8"));
}

/** Normalizes a gallery entry (either a media path string or an object) into `{ media, title, poster, alt }`. */
export function normalizeGalleryItem(entry) {
    if (typeof entry === "string") {
        return { media: entry };
    }
    if (entry && typeof entry === "object") {
        return entry;
    }
    return {};
}

/** Loads the publication, experience, and gallery records in file order. */
export async function loadContent() {
    const [papersDocument, experienceDocument, galleryDocument] = await Promise.all([
        readContentFile("papers.json"),
        readContentFile("experience.json"),
        readContentFile("gallery.json")
    ]);

    return {
        papers: papersDocument.papers,
        experience: experienceDocument.experience,
        gallery: Array.isArray(galleryDocument.videos) ? galleryDocument.videos.map(normalizeGalleryItem) : galleryDocument.videos
    };
}

export function isVideo(source) {
    return typeof source === "string" && VIDEO_EXTENSION.test(source);
}

/**
 * Returns the poster frame for a publication preview video: the explicit `poster` field,
 * or `/media/paper_posters/<video name>.webp` by convention. Image previews have no poster.
 */
export function getPosterPath(paper) {
    if (paper.poster) return paper.poster;
    if (!isVideo(paper.media)) return null;

    const videoName = path.posix.basename(paper.media, path.posix.extname(paper.media));
    return `/media/paper_posters/${videoName}.webp`;
}

/**
 * Returns the AV1 preview path when a matching file exists under `/media/paper_videos/av1/`.
 * Keeps H.264 as an automatic fallback when a paper only provides the H.264 preview.
 */
export function getAv1Path(paper) {
    if (!isVideo(paper.media)) return null;

    const videoName = path.posix.basename(paper.media, path.posix.extname(paper.media));
    const relativePath = `/media/paper_videos/av1/${videoName}.mp4`;
    return existsSync(path.join(repositoryRoot, relativePath.slice(1))) ? relativePath : null;
}

/**
 * Returns the optional poster frame for a gallery video: explicit `poster` field,
 * or `/media/gallery_posters/<video name>.webp` when present on disk.
 */
export function getGalleryPosterPath(item) {
    if (item.poster) return item.poster;
    if (!isVideo(item.media)) return null;

    const videoName = path.posix.basename(item.media, path.posix.extname(item.media));
    const relativePath = `/media/gallery_posters/${videoName}.webp`;
    return existsSync(path.join(repositoryRoot, relativePath.slice(1))) ? relativePath : null;
}

/**
 * Returns the optional AV1 sibling for a gallery video under `/media/gallery/av1/` when present.
 */
export function getGalleryAv1Path(item) {
    if (!isVideo(item.media)) return null;

    const videoName = path.posix.basename(item.media, path.posix.extname(item.media));
    const relativePath = `/media/gallery/av1/${videoName}.mp4`;
    return existsSync(path.join(repositoryRoot, relativePath.slice(1))) ? relativePath : null;
}

function findMp4DimensionsInRange(buffer, start, end) {
    let offset = start;
    while (offset + 8 <= end) {
        let boxSize = buffer.readUInt32BE(offset);
        const boxType = buffer.toString("ascii", offset + 4, offset + 8);
        let headerSize = 8;

        if (boxSize === 1) {
            if (offset + 16 > end) break;
            boxSize = Number(buffer.readBigUInt64BE(offset + 8));
            headerSize = 16;
        } else if (boxSize === 0) {
            boxSize = end - offset;
        }

        if (boxSize < headerSize || offset + boxSize > end) break;

        const contentStart = offset + headerSize;
        const boxEnd = offset + boxSize;

        if (boxType === "moov" || boxType === "trak") {
            const found = findMp4DimensionsInRange(buffer, contentStart, boxEnd);
            if (found) return found;
        } else if (boxType === "tkhd" && contentStart + 84 <= boxEnd) {
            const version = buffer[contentStart];
            const widthOffset = version === 1 ? contentStart + 88 : contentStart + 76;
            if (widthOffset + 8 <= boxEnd) {
                const width = buffer.readUInt32BE(widthOffset) >>> 16;
                const height = buffer.readUInt32BE(widthOffset + 4) >>> 16;
                if (width > 0 && height > 0) return { width, height };
            }
        }

        offset = boxEnd;
    }
    return null;
}

/** Reads pixel dimensions directly from an MP4 file's `tkhd` track header without external binaries. */
export function readMp4Dimensions(rootRelativePath) {
    if (!isVideo(rootRelativePath) || !rootRelativePath.startsWith("/")) return null;
    const absolutePath = path.join(repositoryRoot, rootRelativePath.slice(1));
    if (!existsSync(absolutePath)) return null;

    try {
        const buffer = readFileSync(absolutePath);
        return findMp4DimensionsInRange(buffer, 0, buffer.length);
    } catch {
        return null;
    }
}

/** Lists every root-relative media file the production site needs, without duplicates. */
export function collectProductionMedia({ papers, experience, gallery = [] }) {
    const assets = new Set([...PROFILE_ASSETS, ...EDUCATION_ASSETS]);

    for (const paper of papers) {
        if (paper.media) assets.add(paper.media);
        const av1 = getAv1Path(paper);
        if (av1) assets.add(av1);
        const poster = getPosterPath(paper);
        if (poster) assets.add(poster);
    }

    for (const item of experience) {
        if (item.logo) assets.add(item.logo);
    }

    for (const item of gallery) {
        if (item.media) assets.add(item.media);
        const av1 = getGalleryAv1Path(item);
        if (av1) assets.add(av1);
        const poster = getGalleryPosterPath(item);
        if (poster) assets.add(poster);
    }

    return [...assets];
}
