/*
 * Build-time HTML rendering for content-driven sections of index.html.
 */
import { renderIcon } from "./icons.mjs";
import { getAv1Path, getPosterPath, isVideo } from "./site-content.mjs";

const HIGHLIGHTED_AUTHOR = "Ashkan Mirzaei";
const PAPER_URL_PATTERNS = [/^https?:\/\/(www\.)?arxiv\.org\//i, /\.pdf(?:[?#].*)?$/i];
const VENUE_HONOR_PATTERN = /^(.+?)\s*\(([^()]+)\)\s*$/;

const HTML_ESCAPES = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
};

/** Escapes a value for HTML text content or double-quoted attributes. */
export function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

function isPaperUrl(url) {
    return PAPER_URL_PATTERNS.some((pattern) => pattern.test(url));
}

function renderVenue(venue) {
    const match = VENUE_HONOR_PATTERN.exec(venue.trim());
    if (!match) {
        return `<div class="publication-venue"><span class="venue-badge">${escapeHtml(venue)}</span></div>`;
    }

    const [, baseVenue, honor] = match;
    return `<div class="publication-venue"><span class="venue-badge">${escapeHtml(baseVenue.trim())}</span> <span class="venue-honor">${escapeHtml(honor.trim())}</span></div>`;
}

function renderAuthors(authors) {
    const highlighted = escapeHtml(HIGHLIGHTED_AUTHOR);
    return escapeHtml(authors).replace(highlighted, `<strong>${highlighted}</strong>`);
}

function renderAuthorsNote(paper) {
    if (!paper.authors_note) return "";
    return `<p class="publication-authors-note">${escapeHtml(paper.authors_note)}</p>`;
}

function renderMedia(paper) {
    const hasMedia = typeof paper.media === "string" && paper.media.trim() !== "";
    if (!hasMedia) {
        return `<div class="publication-media"><div class="media-placeholder"><div class="media-placeholder-icon-container">${renderIcon("image", "media-icon")}</div></div></div>`;
    }

    const source = escapeHtml(paper.media);
    const title = escapeHtml(paper.title);
    let mediaMarkup;

    if (isVideo(paper.media)) {
        const av1 = getAv1Path(paper);
        const av1Attr = av1 ? ` data-src-av1="${escapeHtml(av1)}"` : "";
        const poster = getPosterPath(paper);
        const posterAttr = poster ? ` data-poster="${escapeHtml(poster)}"` : "";
        mediaMarkup = `<video class="video-media lazy-video" data-src="${source}"${av1Attr}${posterAttr} muted playsinline loop preload="none" aria-label="${title} preview"></video>`;
    } else {
        mediaMarkup = `<img class="image-media" src="${source}" alt="${title} Preview" loading="lazy" decoding="async">`;
    }

    if (Array.isArray(paper.media_labels) && paper.media_labels.length === 4) {
        const labels = paper.media_labels
            .map((label) => `<div class="media-composite-label-cell"><span>${escapeHtml(label)}</span></div>`)
            .join("");
        mediaMarkup = `<div class="media-composite">${mediaMarkup}<div class="media-composite-label-grid" aria-hidden="true">${labels}</div></div>`;
    }

    return `<div class="publication-media publication-media--interactive" data-lightbox-trigger>${mediaMarkup}<button type="button" class="media-expand-trigger" aria-label="Expand preview: ${title}"><span class="media-expand-hint" aria-hidden="true">${renderIcon("expand")}</span></button></div>`;
}

function renderLinks(paper) {
    const links = [];

    if (paper.url) {
        const isPaper = isPaperUrl(paper.url);
        const label = isPaper ? "Paper" : "Project Page";
        const icon = isPaper ? "file-lines" : "up-right-from-square";
        const paperAttr = paper.url === paper.paper ? " data-paper-link" : "";
        links.push(`<a href="${escapeHtml(paper.url)}" target="_blank" rel="noopener noreferrer" class="project-link" aria-label="${label} (opens in a new tab)"${paperAttr}>${renderIcon(icon)}${label}</a>`);
    }

    if (paper.paper && paper.paper !== paper.url) {
        links.push(`<a href="${escapeHtml(paper.paper)}" target="_blank" rel="noopener noreferrer" class="project-link" aria-label="Paper (opens in a new tab)" data-paper-link>${renderIcon("file-lines")}Paper</a>`);
    }

    if (links.length === 0) return "";
    return `<div class="mt-2.5 publication-links">${links.join("")}</div>`;
}

function renderAbstractToggle(paper, index) {
    if (!paper.abstract) return "";
    return `<button type="button" class="abstract-toggle" aria-expanded="false" aria-controls="abstract-${index}" aria-label="Abstract: ${escapeHtml(paper.title)}">${renderIcon("chevron-down", "abstract-chevron")}</button>`;
}

function renderAbstract(paper, index) {
    if (!paper.abstract) return "";
    return `<div class="abstract-content" id="abstract-${index}"><div class="abstract-inner"><p>${escapeHtml(paper.abstract)}</p></div></div>`;
}

function renderPublication(paper, index) {
    const classes = ["surface-card", "publication-card", paper.abstract ? "is-expandable" : ""]
        .filter(Boolean)
        .join(" ");

    return `<article class="${classes}" id="publication-${index}" data-pub-index="${index}">
        <div class="publication-layout">
            <div class="publication-media-column">
                ${renderMedia(paper)}
            </div>
            <div class="publication-content-column">
                <div class="publication-body">
                    ${renderVenue(paper.venue)}
                    <h3 class="publication-title mb-1">${escapeHtml(paper.title)}</h3>
                    <p class="publication-authors text-sm">${renderAuthors(paper.authors)}</p>
                    ${renderAuthorsNote(paper)}
                    ${renderLinks(paper)}
                    ${renderAbstractToggle(paper, index)}
                </div>
            </div>
        </div>
        ${renderAbstract(paper, index)}
    </article>`;
}

/**
 * Renders the equal-contribution legend only when at least one paper uses an asterisk
 * without its own custom `authors_note`.
 */
export function renderPublicationLegend(papers) {
    const needsLegend = papers.some((paper) => paper.authors.includes("*") && !paper.authors_note);
    return needsLegend ? `<p class="publication-legend">* Equal contribution.</p>` : "";
}

/** Renders publication cards in file order (newest first). */
export function renderPublications(papers) {
    return papers.map(renderPublication).join("\n");
}

function renderExperienceItem(item) {
    const isMonochrome = item.logo_theme === "monochrome";
    const tileClass = `experience-logo-container${isMonochrome ? " experience-logo-container--monochrome" : ""}`;
    const backgroundStyle = item.logo_bg ? ` style="background-color: ${escapeHtml(item.logo_bg)}"` : "";
    const autoBackgroundAttr = item.logo_bg || isMonochrome ? "" : " data-auto-background";

    return `<article class="surface-card timeline-item">
        <div class="experience-item-layout">
            <div class="${tileClass}"${backgroundStyle}>
                <img src="${escapeHtml(item.logo)}" alt="${escapeHtml(item.company)}" class="experience-logo" width="90" height="90" loading="lazy" decoding="async"${autoBackgroundAttr}>
            </div>
            <div>
                <h3 class="mb-1">${escapeHtml(item.company)}</h3>
                <p class="mb-1">${escapeHtml(item.title)}</p>
                <p class="time-range mb-0">${escapeHtml(item.time)}</p>
            </div>
        </div>
    </article>`;
}

/** Renders experience timeline cards in file order (oldest first, newest on the right). */
export function renderExperience(experience) {
    return experience.map(renderExperienceItem).join("\n");
}
