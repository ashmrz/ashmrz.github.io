/*
 * Build-time HTML rendering for content-driven sections of index.html.
 */
import { renderIcon } from "./icons.mjs";
import { getAv1Path, getPaperSlug, getPosterPath, isVideo } from "./site-content.mjs";

const HIGHLIGHTED_AUTHOR = "Ashkan Mirzaei";
const PAPER_URL_PATTERNS = [/^https?:\/\/(www\.)?arxiv\.org\//i, /\.pdf(?:[?#].*)?$/i];
const VENUE_HONOR_PATTERN = /^(.+?)\s*\(([^()]+)\)\s*$/;
const ABSTRACT_URL_PATTERN = /https?:\/\/[^\s<>"]+/g;
const TRAILING_PUNCTUATION_PATTERN = /[.,;:!?]$/;
const CLOSING_DELIMITERS = { ")": "(", "]": "[", "}": "{" };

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

function renderLinks(paper, slug) {
    const items = [];

    if (paper.url) {
        const isPaper = isPaperUrl(paper.url);
        const label = isPaper ? "Paper" : "Project Page";
        const icon = isPaper ? "file-lines" : "up-right-from-square";
        const paperAttr = paper.url === paper.paper ? " data-paper-link" : "";
        items.push(`<a href="${escapeHtml(paper.url)}" target="_blank" rel="noopener noreferrer" class="project-link" aria-label="${label} (opens in a new tab)"${paperAttr}>${renderIcon(icon)}${label}</a>`);
    }

    if (paper.paper && paper.paper !== paper.url) {
        items.push(`<a href="${escapeHtml(paper.paper)}" target="_blank" rel="noopener noreferrer" class="project-link" aria-label="Paper (opens in a new tab)" data-paper-link>${renderIcon("file-lines")}Paper</a>`);
    }

    if (paper.abstract) {
        items.push(`<button type="button" class="abstract-toggle" aria-expanded="false" aria-controls="abstract-${escapeHtml(slug)}" aria-label="Abstract: ${escapeHtml(paper.title)}">Abstract${renderIcon("chevron-down", "abstract-chevron")}</button>`);
    }

    items.push(`<a href="#${escapeHtml(slug)}" class="paper-permalink" aria-label="Copy link to ${escapeHtml(paper.title)}" title="Copy link"><span class="paper-permalink-icon paper-permalink-icon--link">${renderIcon("link")}</span><span class="paper-permalink-icon paper-permalink-icon--check">${renderIcon("check")}</span></a>`);

    return `<div class="publication-links">${items.join("")}</div>`;
}

function splitUrlAndTrailingPunctuation(rawUrl) {
    let url = rawUrl;
    let trailing = "";

    while (url.length > 0) {
        const last = url[url.length - 1];
        if (TRAILING_PUNCTUATION_PATTERN.test(last)) {
            url = url.slice(0, -1);
            trailing = last + trailing;
            continue;
        }

        const opener = CLOSING_DELIMITERS[last];
        if (opener) {
            const openCount = url.split(opener).length - 1;
            const closeCount = url.split(last).length - 1;
            if (closeCount > openCount) {
                url = url.slice(0, -1);
                trailing = last + trailing;
                continue;
            }
        }
        break;
    }

    return { url, trailing };
}

function isSafeHttpUrl(candidate) {
    try {
        const parsed = new URL(candidate);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
        return false;
    }
}

/** Extracts validated HTTP(S) URLs from plain text (for build-time link checking). */
export function extractTextUrls(text) {
    if (typeof text !== "string" || !text) return [];
    const found = [];

    for (const match of text.matchAll(ABSTRACT_URL_PATTERN)) {
        const { url } = splitUrlAndTrailingPunctuation(match[0]);
        if (isSafeHttpUrl(url)) found.push(url);
    }

    return found;
}

function renderAbstractText(text) {
    let html = "";
    let lastIndex = 0;

    for (const match of text.matchAll(ABSTRACT_URL_PATTERN)) {
        const start = match.index;
        const { url, trailing } = splitUrlAndTrailingPunctuation(match[0]);

        html += escapeHtml(text.slice(lastIndex, start));

        if (isSafeHttpUrl(url)) {
            const display = url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
            html += `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(display)} (opens in a new tab)">${escapeHtml(display)}</a>`;
            html += escapeHtml(trailing);
        } else {
            html += escapeHtml(match[0]);
        }

        lastIndex = start + match[0].length;
    }

    html += escapeHtml(text.slice(lastIndex));
    return html;
}

function renderAbstract(paper, slug) {
    if (!paper.abstract) return "";
    return `<div class="abstract-content" id="abstract-${escapeHtml(slug)}"><div class="abstract-inner"><p>${renderAbstractText(paper.abstract)}</p></div></div>`;
}

function renderPublication(paper, index) {
    const slug = getPaperSlug(paper);
    const classes = ["surface-card", "publication-card", paper.abstract ? "is-expandable" : ""]
        .filter(Boolean)
        .join(" ");

    return `<article class="${classes}" id="${escapeHtml(slug)}" data-pub-index="${index}">
        <div class="publication-layout">
            <div class="publication-media-column">
                ${renderMedia(paper)}
            </div>
            <div class="publication-content-column">
                <div class="publication-body">
                    ${renderVenue(paper.venue)}
                    <h3 class="publication-title">${escapeHtml(paper.title)}</h3>
                    <p class="publication-authors">${renderAuthors(paper.authors)}</p>
                    ${renderAuthorsNote(paper)}
                    ${renderLinks(paper, slug)}
                </div>
            </div>
        </div>
        ${renderAbstract(paper, slug)}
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
    const tileClass = [
        "experience-logo-container",
        isMonochrome ? "experience-logo-container--monochrome" : "",
        item.logo_size === "inset" ? "experience-logo-container--inset" : ""
    ].filter(Boolean).join(" ");
    const backgroundStyle = item.logo_bg ? ` style="background-color: ${escapeHtml(item.logo_bg)}"` : "";
    const autoBackgroundAttr = item.logo_bg || isMonochrome ? "" : " data-auto-background";

    return `<article class="surface-card timeline-item">
        <div class="experience-item-layout">
            <div class="${tileClass}"${backgroundStyle}>
                <img src="${escapeHtml(item.logo)}" alt="${escapeHtml(item.company)}" class="experience-logo" width="88" height="88" decoding="async"${autoBackgroundAttr}>
            </div>
            <div>
                <h3>${escapeHtml(item.company)}</h3>
                <p>${escapeHtml(item.title)}</p>
                <p class="time-range">${escapeHtml(item.time)}</p>
            </div>
        </div>
    </article>`;
}

/** Renders experience timeline cards in file order (oldest first, newest on the right). */
export function renderExperience(experience) {
    return experience.map(renderExperienceItem).join("\n");
}
