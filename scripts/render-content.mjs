/*
 * Build-time HTML rendering for the content-driven sections of index.html.
 * The browser script only adds behavior (search, abstract toggles, lazy media) on top of this markup.
 */
import { renderIcon } from "./icons.mjs";
import { getAv1Path, getPosterPath, isVideo } from "./site-content.mjs";

const HIGHLIGHTED_AUTHOR = "Ashkan Mirzaei";
const PAPER_URL_PATTERNS = [/^https?:\/\/(www\.)?arxiv\.org\//i, /\.pdf(?:[?#].*)?$/i];

const HTML_ESCAPES = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
};

/** Escapes a value for use in HTML text or a double-quoted attribute. */
export function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

function isPaperUrl(url) {
    return PAPER_URL_PATTERNS.some((pattern) => pattern.test(url));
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
        return `<div class="media-container-custom"><div class="media-placeholder"><div class="media-placeholder-icon-container">${renderIcon("image", "media-icon")}</div></div></div>`;
    }

    const source = escapeHtml(paper.media);
    const title = escapeHtml(paper.title);
    let media;

    if (isVideo(paper.media)) {
        // The browser script assigns the poster and AV1/H.264 sources as the video approaches the viewport.
        const av1 = getAv1Path(paper);
        const av1Attribute = av1 ? ` data-src-av1="${escapeHtml(av1)}"` : "";
        const poster = getPosterPath(paper);
        const posterAttribute = poster ? ` data-poster="${escapeHtml(poster)}"` : "";
        media = `<video class="video-media lazy-video" data-src="${source}"${av1Attribute}${posterAttribute} muted playsinline loop preload="none" aria-label="${title} preview"></video>`;
    } else {
        media = `<img class="image-media" src="${source}" alt="${title} Preview" loading="lazy" decoding="async">`;
    }

    let content = media;
    if (Array.isArray(paper.media_labels) && paper.media_labels.length === 4) {
        const labels = paper.media_labels
            .map((label) => `<div class="media-composite-label-cell"><span>${escapeHtml(label)}</span></div>`)
            .join("");

        content = `<div class="media-composite">${media}<div class="media-composite-label-grid" aria-hidden="true">${labels}</div></div>`;
    }

    return `<div class="media-container-custom media-container-interactive" data-lightbox-trigger role="button" tabindex="0" aria-label="Expand preview: ${title}">${content}<span class="media-expand-hint" aria-hidden="true">${renderIcon("expand")}</span></div>`;
}

function renderLinks(paper) {
    const items = [];

    if (paper.url) {
        const isPaper = isPaperUrl(paper.url);
        const label = isPaper ? "Paper" : "Project Page";
        const icon = isPaper ? "file-lines" : "up-right-from-square";
        const paperAttribute = paper.url === paper.paper ? " data-paper-link" : "";
        items.push(`<a href="${escapeHtml(paper.url)}" target="_blank" rel="noopener noreferrer" class="project-link" aria-label="${label} (opens in a new tab)"${paperAttribute}>${renderIcon(icon)}${label}</a>`);
    }

    if (paper.paper && paper.paper !== paper.url) {
        items.push(`<a href="${escapeHtml(paper.paper)}" target="_blank" rel="noopener noreferrer" class="project-link" aria-label="Paper (opens in a new tab)" data-paper-link>${renderIcon("file-lines")}Paper</a>`);
    }

    if (items.length === 0) return "";

    return `<div class="mt-2.5 publication-links">${items.join("")}</div>`;
}

function renderAbstractToggle(paper, index) {
    if (!paper.abstract) return "";

    const abstractId = `abstract-${index}`;
    return `<button type="button" class="abstract-toggle" aria-expanded="false" aria-controls="${abstractId}" aria-label="Abstract: ${escapeHtml(paper.title)}">${renderIcon("chevron-down", "abstract-chevron")}</button>`;
}

function renderAbstract(paper, index) {
    if (!paper.abstract) return "";

    const abstractId = `abstract-${index}`;
    return `<div class="abstract-content" id="${abstractId}"><div class="abstract-inner"><p>${escapeHtml(paper.abstract)}</p></div></div>`;
}

function renderPublication(paper, index) {
    const cardClass = ["publication-card", "publication-card-custom", paper.abstract ? "pointer" : ""].filter(Boolean).join(" ");

    return `<div class="w-full" data-pub-index="${index}">
        <div class="${cardClass}" id="publication-${index}">
            <div class="publication-layout">
                <div class="publication-media-column">
                    ${renderMedia(paper)}
                </div>
                <div class="publication-content-column">
                    <div class="publication-body-custom">
                        <span class="venue-badge">${escapeHtml(paper.venue)}</span>
                        <h3 class="publication-title mb-1">${escapeHtml(paper.title)}</h3>
                        <p class="publication-authors mb-0 text-sm">${renderAuthors(paper.authors)}</p>
                        ${renderAuthorsNote(paper)}
                        ${renderLinks(paper)}
                        ${renderAbstractToggle(paper, index)}
                    </div>
                </div>
            </div>
            ${renderAbstract(paper, index)}
        </div>
    </div>`;
}

/**
 * Explains the asterisk used in author lists. A paper whose marks mean something else
 * carries its own `authors_note`, so the legend is only rendered for the others.
 */
export function renderPublicationLegend(papers) {
    const needsLegend = papers.some((paper) => paper.authors.includes("*") && !paper.authors_note);
    return needsLegend ? `<p class="publication-legend">* Equal contribution.</p>` : "";
}

/** Renders the publication cards in file order (newest first). */
export function renderPublications(papers) {
    return papers.map(renderPublication).join("\n");
}

function renderExperienceItem(item) {
    const isMonochrome = item.logo_theme === "monochrome";
    const containerClass = `experience-logo-container${isMonochrome ? " experience-logo-container--monochrome" : ""}`;
    const backgroundStyle = item.logo_bg ? ` style="background-color: ${escapeHtml(item.logo_bg)}"` : "";
    // Logos without an explicit background get one picked in the browser from their brightness.
    const autoBackground = item.logo_bg || isMonochrome ? "" : " data-auto-background";

    return `<div class="timeline-item">
        <div class="experience-item-layout">
            <div class="${containerClass}"${backgroundStyle}>
                <img src="${escapeHtml(item.logo)}" alt="${escapeHtml(item.company)}" class="experience-logo" width="90" height="90" loading="lazy" decoding="async"${autoBackground}>
            </div>
            <div>
                <h3 class="mb-1">${escapeHtml(item.company)}</h3>
                <p class="mb-1">${escapeHtml(item.title)}</p>
                <p class="time-range mb-0">${escapeHtml(item.time)}</p>
            </div>
        </div>
    </div>`;
}

/** Renders the experience timeline in file order (oldest first, newest at the right edge). */
export function renderExperience(experience) {
    return experience.map(renderExperienceItem).join("\n");
}
