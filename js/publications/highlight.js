/*
 * Zero-DOM-mutation search term highlighting powered by the CSS Custom Highlight API.
 * Ranges are painted directly by the browser via `::highlight(search-match)`, leaving
 * existing inline markup (such as highlighted author names) completely untouched.
 */
const HIGHLIGHT_NAME = "search-match";
const HIGHLIGHTABLE_SELECTOR = ".publication-venue, .publication-title, .publication-authors, .abstract-content p";

function supportsCustomHighlights() {
    return typeof window.Highlight === "function" && Boolean(window.CSS?.highlights);
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildTermPattern(terms) {
    const unique = [...new Set(
        terms
            .map((term) => term.trim().toLowerCase())
            .filter((term) => term.length >= 2)
    )].sort((a, b) => b.length - a.length);

    if (unique.length === 0) return null;
    return new RegExp(unique.map(escapeRegExp).join("|"), "gi");
}

function collectRangesInElement(element, pattern, ranges) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let node;

    while ((node = walker.nextNode())) {
        const text = node.nodeValue;
        if (!text) continue;

        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(text)) !== null) {
            const range = new Range();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            ranges.push(range);
        }
    }
}

/** Clears all active search highlights. */
export function clearSearchHighlights() {
    if (!supportsCustomHighlights()) return;
    window.CSS.highlights.delete(HIGHLIGHT_NAME);
}

/**
 * Highlights matched terms across visible publication cards.
 *
 * @param {Array<{ card: Element, terms: string[] }>} matches Matched cards and their terms.
 */
export function applySearchHighlights(matches) {
    if (!supportsCustomHighlights()) return;

    const ranges = [];

    for (const { card, terms } of matches) {
        if (card.hidden) continue;

        const pattern = buildTermPattern(terms);
        if (!pattern) continue;

        for (const element of card.querySelectorAll(HIGHLIGHTABLE_SELECTOR)) {
            collectRangesInElement(element, pattern, ranges);
        }
    }

    if (ranges.length === 0) {
        window.CSS.highlights.delete(HIGHLIGHT_NAME);
        return;
    }

    window.CSS.highlights.set(HIGHLIGHT_NAME, new window.Highlight(...ranges));
}
