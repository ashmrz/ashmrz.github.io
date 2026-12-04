import MiniSearch from "minisearch";
import { mediaQueries, onMediaChange } from "../media-queries.js";
import { applySearchHighlights, clearSearchHighlights } from "./highlight.js";
import { createSpotlightSuggestions, getSynonymQueries } from "./suggestions.js";

const SEARCH_DEBOUNCE_MS = 120;
const KEYBOARD_HEIGHT_DELTA_PX = 140;
const ORIENTATION_WIDTH_DELTA_PX = 20;
const MOBILE_SCROLL_BLUR_PX = 36;
const FLIP_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const SNIPPET_RADIUS_CHARS = 64;

function getViewportSize() {
    const viewport = window.visualViewport;
    return {
        width: viewport ? viewport.width : window.innerWidth,
        height: viewport ? viewport.height : window.innerHeight
    };
}

function getStickyTopPx(stickyElement) {
    const computedTop = parseFloat(getComputedStyle(stickyElement).top);
    if (!Number.isFinite(computedTop)) {
        return mediaQueries.tablet.matches ? 16 : 24;
    }
    if (stickyElement.classList.contains("is-fixed")) {
        const vvOffset = parseFloat(stickyElement.style.getPropertyValue("--vv-offset-top")) || 0;
        return Math.max(0, computedTop - vvOffset);
    }
    return computedTop;
}

function getVisualViewportOffsetTop() {
    const viewport = window.visualViewport;
    if (!viewport || viewport.scale > 1.01) return 0;
    const rawOffsetTop = Number.isFinite(viewport.offsetTop) ? viewport.offsetTop : 0;
    // Also check pageTop - scrollY for iOS 26 WKWebView (Chrome on iOS) where offsetTop can under-report keyboard pan.
    const pageDelta = Number.isFinite(viewport.pageTop) && window.scrollY >= 0
        ? viewport.pageTop - window.scrollY
        : 0;
    return Math.max(0, Math.round(Math.max(rawOffsetTop, pageDelta)));
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildAbstractSnippetNode(abstract, terms) {
    const cleanTerms = [...new Set(
        terms.map((term) => term.trim()).filter((term) => term.length >= 2)
    )].sort((a, b) => b.length - a.length);
    if (!abstract || cleanTerms.length === 0) return null;

    const pattern = new RegExp(cleanTerms.map(escapeRegExp).join("|"), "gi");
    const firstMatch = pattern.exec(abstract);
    if (!firstMatch) return null;

    const matchIndex = firstMatch.index;
    const startRaw = Math.max(0, matchIndex - SNIPPET_RADIUS_CHARS);
    const endRaw = Math.min(abstract.length, matchIndex + firstMatch[0].length + SNIPPET_RADIUS_CHARS);

    const start = startRaw > 0 ? Math.max(startRaw, abstract.indexOf(" ", startRaw) + 1) : 0;
    const endSpace = endRaw < abstract.length ? abstract.lastIndexOf(" ", endRaw) : abstract.length;
    const end = endSpace > matchIndex ? endSpace : endRaw;
    const excerpt = abstract.slice(start, end).trim();

    const paragraph = document.createElement("p");
    paragraph.className = "search-match-snippet";
    if (start > 0) paragraph.append(document.createTextNode("… "));

    pattern.lastIndex = 0;
    let cursor = 0;
    let hit;
    while ((hit = pattern.exec(excerpt)) !== null) {
        if (hit.index > cursor) {
            paragraph.append(document.createTextNode(excerpt.slice(cursor, hit.index)));
        }
        const mark = document.createElement("mark");
        mark.textContent = hit[0];
        paragraph.append(mark);
        cursor = hit.index + hit[0].length;
    }

    if (cursor < excerpt.length) {
        paragraph.append(document.createTextNode(excerpt.slice(cursor)));
    }
    if (end < abstract.length) paragraph.append(document.createTextNode(" …"));

    return paragraph;
}

/**
 * Coordinates the sticky publication search pill: floating elevation, compact phone
 * placeholder, full-width phone focus expansion, scroll-to-blur, and soft-keyboard detection.
 */
function initStickySearchBar(dock, field, input, { closeNavMenu }) {
    const stickyElement = dock || field;
    let scrollFrameId = 0;
    const focusSyncTimers = [];

    const initialSize = getViewportSize();
    let idleWidth = initialSize.width;
    let idleHeight = initialSize.height;
    let focusBaselineWidth = initialSize.width;
    let focusBaselineHeight = initialSize.height;
    let minFocusedHeight = initialSize.height;
    let keyboardOpen = false;
    let touchOriginY = null;

    function clearFocusSyncTimers() {
        while (focusSyncTimers.length > 0) {
            clearTimeout(focusSyncTimers.pop());
        }
    }

    function syncPlaceholder() {
        const isCompactPhone = mediaQueries.phone.matches && !document.body.classList.contains("search-mobile-expanded");
        input.placeholder = isCompactPhone ? "Search" : "Search publications";
    }

    function setMobileExpanded(expanded) {
        document.body.classList.toggle("search-mobile-expanded", expanded && mediaQueries.phone.matches);
        syncPlaceholder();
    }

    function updateStickyElevation() {
        scrollFrameId = 0;
        const stickyTop = getStickyTopPx(stickyElement);
        const isTouchFocused = mediaQueries.touchDevice.matches && document.activeElement === input;
        const isPhoneFocused = mediaQueries.phone.matches && document.activeElement === input;
        const vvOffsetTop = isTouchFocused ? getVisualViewportOffsetTop() : 0;
        const rail = stickyElement.parentElement;
        const railRect = rail ? rail.getBoundingClientRect() : stickyElement.getBoundingClientRect();
        const dockHeight = stickyElement.offsetHeight || field.offsetHeight || 46;
        const isStuck = isPhoneFocused || (railRect.top <= stickyTop + vvOffsetTop + 4 && window.scrollY > 0);
        const isFixed = Boolean(dock) && (
            isPhoneFocused ||
            (railRect.top <= stickyTop + vvOffsetTop + 1 && railRect.bottom > stickyTop + vvOffsetTop + dockHeight && window.scrollY > 0)
        );

        dock?.style.setProperty("--vv-offset-top", isFixed && vvOffsetTop > 0 ? `${vvOffsetTop}px` : "0px");
        if (isTouchFocused && window.visualViewport) {
            dock?.style.setProperty("--vv-height", `${Math.round(window.visualViewport.height)}px`);
        } else {
            dock?.style.removeProperty("--vv-height");
        }

        dock?.classList.toggle("is-fixed", isFixed);
        field.classList.toggle("is-stuck", isStuck);
    }

    function scheduleStickyUpdate() {
        if (scrollFrameId) return;
        scrollFrameId = requestAnimationFrame(updateStickyElevation);
    }

    function scheduleFocusViewportSync() {
        clearFocusSyncTimers();
        scheduleStickyUpdate();
        // iOS Safari / Chrome on iOS animate keyboard + URL bar pan over ~300ms and can omit the final visualViewport event.
        for (const delay of [80, 200, 380]) {
            focusSyncTimers.push(setTimeout(() => {
                if (document.activeElement === input) {
                    updateStickyElevation();
                }
            }, delay));
        }
    }

    function handleViewportResize() {
        const { width, height } = getViewportSize();

        if (document.activeElement !== input) {
            if (Math.abs(width - idleWidth) > ORIENTATION_WIDTH_DELTA_PX) {
                idleWidth = width;
                idleHeight = height;
            } else {
                idleHeight = Math.max(idleHeight, height);
            }
            return;
        }

        if (!mediaQueries.touchDevice.matches) return;

        // Ignore device rotation instead of treating a width change as keyboard dismissal.
        if (Math.abs(width - focusBaselineWidth) > ORIENTATION_WIDTH_DELTA_PX) {
            focusBaselineWidth = width;
            focusBaselineHeight = height;
            minFocusedHeight = height;
            keyboardOpen = false;
            return;
        }

        if (height < minFocusedHeight) {
            minFocusedHeight = height;
        }

        // Restoring >= 140px of viewport height signals a dismissed virtual keyboard.
        if (keyboardOpen && height - minFocusedHeight >= KEYBOARD_HEIGHT_DELTA_PX) {
            keyboardOpen = false;
            input.blur();
            return;
        }

        if (focusBaselineHeight - height >= KEYBOARD_HEIGHT_DELTA_PX) {
            keyboardOpen = true;
        }
    }

    field.addEventListener("pointerdown", (event) => {
        if (event.target === input || event.target.closest("button")) return;
        event.preventDefault();
        input.focus();
    });

    input.addEventListener("focus", () => {
        const { width, height } = getViewportSize();
        focusBaselineWidth = width;
        focusBaselineHeight = Math.abs(width - idleWidth) <= ORIENTATION_WIDTH_DELTA_PX
            ? Math.max(height, idleHeight)
            : height;
        minFocusedHeight = height;
        keyboardOpen = focusBaselineHeight - height >= KEYBOARD_HEIGHT_DELTA_PX;

        if (mediaQueries.phone.matches) {
            closeNavMenu();
            setMobileExpanded(true);
        }

        if (mediaQueries.touchDevice.matches) {
            updateStickyElevation();
            scheduleFocusViewportSync();
        }
    });

    input.addEventListener("blur", () => {
        keyboardOpen = false;
        touchOriginY = null;
        clearFocusSyncTimers();
        setMobileExpanded(false);
        updateStickyElevation();
    });

    // Dismiss the mobile keyboard and collapse the search pill when the visitor scrolls the list.
    window.addEventListener("touchstart", (event) => {
        if (document.activeElement !== input || !mediaQueries.touchDevice.matches) return;
        if (stickyElement.contains(event.target)) {
            touchOriginY = null;
            return;
        }
        touchOriginY = event.touches[0]?.clientY ?? null;
    }, { passive: true });

    window.addEventListener("touchmove", (event) => {
        if (touchOriginY === null || document.activeElement !== input) return;
        const currentY = event.touches[0]?.clientY;
        if (currentY !== undefined && Math.abs(currentY - touchOriginY) >= MOBILE_SCROLL_BLUR_PX) {
            touchOriginY = null;
            input.blur();
        }
    }, { passive: true });

    window.addEventListener("touchend", () => {
        touchOriginY = null;
    }, { passive: true });

    window.visualViewport?.addEventListener("resize", () => {
        handleViewportResize();
        scheduleStickyUpdate();
    });
    window.visualViewport?.addEventListener("scroll", scheduleStickyUpdate, { passive: true });

    onMediaChange(mediaQueries.phone, () => {
        setMobileExpanded(document.activeElement === input);
        scheduleStickyUpdate();
    });
    onMediaChange(mediaQueries.tablet, scheduleStickyUpdate);

    window.addEventListener("scroll", scheduleStickyUpdate, { passive: true });
    window.addEventListener("resize", () => {
        scheduleStickyUpdate();
        handleViewportResize();
    }, { passive: true });

    syncPlaceholder();
    updateStickyElevation();

    return {
        syncStickyElevation: updateStickyElevation
    };
}

function buildPublicationIndex(container) {
    const authorIndex = new Map();
    const authorKeyByVariant = new Map();
    const authorLinks = [];

    const entries = Array.from(container.children, (card, index) => {
        const venueBase = card.querySelector(".venue-badge")?.textContent.trim() || "";
        const venueHonor = card.querySelector(".venue-honor")?.textContent.trim() || "";
        const venue = [venueBase, venueHonor].filter(Boolean).join(" ");
        const title = card.querySelector(".publication-title")?.textContent.trim() || "";
        const authors = card.querySelector(".publication-authors")?.textContent.trim() || "";
        const abstract = card.querySelector(".abstract-content")?.textContent.trim() || "";
        const paperUrl = card.querySelector("a[data-paper-link]")?.getAttribute("href") || "";
        const video = card.querySelector("video[data-poster]");
        const image = card.querySelector("img.image-media");
        const thumbSrc = video?.dataset.poster || image?.getAttribute("src") || "";

        const coAuthors = [];
        for (const link of card.querySelectorAll("a.author-filter[data-author-filter]")) {
            const canonical = link.dataset.authorFilter?.trim();
            if (!canonical) continue;
            const key = canonical.toLowerCase();
            const display = link.textContent.trim();
            link.dataset.filterTitle = link.title;
            authorLinks.push({ link, key, canonical });
            coAuthors.push(canonical);

            authorKeyByVariant.set(key, key);
            if (display) {
                authorKeyByVariant.set(display.toLowerCase(), key);
            }

            let record = authorIndex.get(key);
            if (!record) {
                record = { canonical, ids: [], termsById: new Map() };
                authorIndex.set(key, record);
            }
            if (!record.termsById.has(index)) {
                record.ids.push(index);
                record.termsById.set(index, []);
            }
            const terms = record.termsById.get(index);
            if (display && !terms.includes(display)) terms.push(display);
            if (!terms.includes(canonical)) terms.push(canonical);
        }

        return {
            id: index,
            card,
            venue,
            venueBase,
            venueHonor,
            title,
            authors,
            coAuthors,
            abstract,
            paperUrl,
            thumbSrc,
            headerSearchableText: [venue, title, authors, paperUrl].join("\n").toLowerCase(),
            searchableText: [venue, title, authors, abstract, paperUrl].join("\n").toLowerCase()
        };
    });

    const entryById = new Map(entries.map((entry) => [entry.id, entry]));

    const searchIndex = new MiniSearch({
        fields: ["title", "venue", "authors", "abstract", "paperUrl"],
        storeFields: [],
        searchOptions: {
            boost: { title: 4, venue: 2.5, authors: 2, abstract: 1, paperUrl: 0.5 },
            prefix: true,
            fuzzy: (term) => (term.length >= 4 ? 0.2 : false),
            combineWith: "AND"
        }
    });
    searchIndex.addAll(entries);

    return { entries, entryById, searchIndex, authorIndex, authorKeyByVariant, authorLinks };
}

function syncQueryParam(query, { dropPaperHash = false } = {}) {
    const url = new URL(window.location.href);
    if (query) {
        url.searchParams.set("q", query);
    } else {
        url.searchParams.delete("q");
    }
    if (dropPaperHash) {
        url.hash = "";
    }

    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
        window.history.replaceState(null, "", nextUrl);
    }
}

/**
 * Wires Spotlight-style typo-tolerant ranked publication search with live suggestions,
 * inline type-ahead completion, `?q=` URL synchronization, CSS Custom Highlight matches,
 * abstract-only match context snippets, pre-paint scroll anchoring, and FLIP animations.
 */
export function initPublicationSearch(container, { closeNavMenu, expandAbstract, hasInitialPaperHash = false }) {
    const input = document.getElementById("publicationSearch");
    const dock = document.getElementById("search-dock");
    const field = document.getElementById("search-field");
    const suggestionsPanel = document.getElementById("search-suggestions");
    const ghostEl = document.getElementById("search-ghost");
    const ghostPrefix = ghostEl?.querySelector(".search-ghost-prefix") ?? null;
    const ghostSuffix = ghostEl?.querySelector(".search-ghost-suffix") ?? null;
    const statusText = document.getElementById("publication-search-status");
    const emptyState = document.getElementById("publication-empty");
    const emptyTerm = document.getElementById("publication-empty-term");
    const emptySuggestions = document.getElementById("publication-empty-suggestions");
    const emptyClearButton = document.getElementById("publication-search-clear");
    const inlineClearButton = document.getElementById("publication-search-clear-inline");
    const publicationsSection = document.getElementById("publications");

    if (!input) {
        return {
            ensureCardVisible() {},
            focusPaperCard(card, { instant = false } = {}) {
                if (!card) return;
                expandAbstract?.(card, { instantCloseOthers: true, instantExpand: instant });
                card.scrollIntoView({ behavior: instant || mediaQueries.reducedMotion.matches ? "instant" : "smooth" });
            }
        };
    }

    const stickyElement = dock || field;
    const stickyBar = field
        ? initStickySearchBar(dock, field, input, { closeNavMenu })
        : { syncStickyElevation() {} };

    const { entries, entryById, searchIndex, authorIndex, authorKeyByVariant, authorLinks } = buildPublicationIndex(container);
    const activeAnimations = new Set();
    let debounceTimerId;
    let previousSignature = entries.map((entry) => entry.id).join(",");

    function cancelAnimations() {
        for (const animation of activeAnimations) {
            animation.cancel();
        }
        activeAnimations.clear();
    }

    function trackAnimation(animation) {
        activeAnimations.add(animation);
        animation.finished.finally(() => activeAnimations.delete(animation)).catch(() => {});
    }

    function animateEntrance(element, delayMs = 0) {
        if (!element || typeof element.animate !== "function") return;
        trackAnimation(element.animate(
            [
                { opacity: 0, transform: "translateY(10px)" },
                { opacity: 1, transform: "translateY(0)" }
            ],
            { duration: 220, delay: delayMs, easing: FLIP_EASING, fill: "backwards" }
        ));
    }

    /**
     * Computes the scrollY that docks the sticky search pill in its top-most position
     * while placing the first matching publication (or empty state) cleanly below it.
     */
    function getSearchAnchorY() {
        if (!publicationsSection) return null;
        if (!field || !stickyElement) {
            const scrollMarginTop = parseFloat(getComputedStyle(publicationsSection).scrollMarginTop) || 84;
            return Math.max(0, Math.round(window.scrollY + publicationsSection.getBoundingClientRect().top - scrollMarginTop));
        }

        const stickyTop = getStickyTopPx(stickyElement);
        const sectionTop = window.scrollY + publicationsSection.getBoundingClientRect().top;
        const stickyStartY = sectionTop - stickyTop;
        const listTop = window.scrollY + container.getBoundingClientRect().top;
        const resultGap = mediaQueries.tablet.matches ? 16 : 20;
        const pillHeight = dock?.offsetHeight || field.offsetHeight;
        const listAlignedY = listTop - (stickyTop + pillHeight + resultGap);
        return Math.max(0, Math.round(Math.max(stickyStartY, listAlignedY)));
    }

    function jumpToScrollY(targetY) {
        window.scrollTo({ top: targetY, behavior: "instant" });
        stickyBar.syncStickyElevation();
        window.dispatchEvent(new Event("scroll"));
    }

    function findMatches(query) {
        if (!query) {
            return {
                matchedIds: entries.map((entry) => entry.id),
                termsById: new Map()
            };
        }

        const exactAuthorKey = authorKeyByVariant.get(query.toLowerCase());
        const exactAuthor = exactAuthorKey ? authorIndex.get(exactAuthorKey) : null;
        if (exactAuthor) {
            return {
                matchedIds: [...exactAuthor.ids],
                termsById: new Map(exactAuthor.termsById)
            };
        }

        const matchedIds = [];
        const termsById = new Map();
        const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);

        function addSearchResults(queryText, extraTokens) {
            for (const result of searchIndex.search(queryText)) {
                if (!termsById.has(result.id)) {
                    matchedIds.push(result.id);
                    termsById.set(result.id, [...extraTokens, ...(result.terms ?? [])]);
                }
            }
        }

        addSearchResults(query, tokens);

        for (const aliasQuery of getSynonymQueries(query)) {
            addSearchResults(aliasQuery, [...tokens, ...aliasQuery.split(/\s+/)]);
        }

        // Append exact substring matches (e.g. arXiv IDs or partial tokens) after ranked hits.
        for (const entry of entries) {
            if (!termsById.has(entry.id) && tokens.every((token) => entry.searchableText.includes(token))) {
                matchedIds.push(entry.id);
                termsById.set(entry.id, tokens);
            }
        }

        return { matchedIds, termsById };
    }

    function syncHighlights(matchedIds, termsById, trimmedQuery) {
        if (!trimmedQuery || matchedIds.length === 0) {
            clearSearchHighlights();
            return;
        }

        const highlightTargets = [];
        for (const id of matchedIds) {
            const entry = entryById.get(id);
            const terms = termsById.get(id);
            if (entry && terms) {
                highlightTargets.push({ card: entry.card, terms });
            }
        }
        applySearchHighlights(highlightTargets);
    }

    function syncAbstractSnippets(matchedSet, termsById, trimmedQuery) {
        for (const entry of entries) {
            const existingSnippet = entry.card.querySelector(".search-match-snippet");
            if (!trimmedQuery || !matchedSet.has(entry.id)) {
                existingSnippet?.remove();
                continue;
            }

            const terms = (termsById.get(entry.id) ?? []).filter((term) => term.length >= 2);
            const matchedInHeader = terms.some((term) => entry.headerSearchableText.includes(term.toLowerCase()));
            if (matchedInHeader || !entry.abstract) {
                existingSnippet?.remove();
                continue;
            }

            const snippet = buildAbstractSnippetNode(entry.abstract, terms);
            const body = entry.card.querySelector(".publication-body");
            if (!snippet || !body) {
                existingSnippet?.remove();
                continue;
            }

            if (existingSnippet) {
                existingSnippet.replaceWith(snippet);
            } else {
                body.append(snippet);
            }
        }
    }

    function syncActiveAuthorLinks(trimmedQuery) {
        const activeAuthorKey = authorKeyByVariant.get(trimmedQuery.toLowerCase()) || "";

        for (const { link, key, canonical } of authorLinks) {
            const isActive = activeAuthorKey !== "" && key === activeAuthorKey;
            link.classList.toggle("is-active", isActive);
            if (isActive) {
                link.setAttribute("aria-current", "true");
            } else {
                link.removeAttribute("aria-current");
            }
            link.title = isActive ? `Clear ${canonical} filter` : (link.dataset.filterTitle || "");
        }
    }

    function updateDom(matchedIds, termsById, rawValue, trimmedQuery) {
        const matchedSet = new Set(matchedIds);
        const orderedEntries = [
            ...matchedIds.map((id) => entryById.get(id)).filter(Boolean),
            ...entries.filter((entry) => !matchedSet.has(entry.id))
        ];

        orderedEntries.forEach((entry, targetIndex) => {
            const isMatch = matchedSet.has(entry.id);
            entry.card.hidden = !isMatch;

            const video = entry.card.querySelector("video");
            if (!isMatch && video && !video.paused) {
                video.pause();
            }

            // Reorder only cards whose position changed, using moveBefore when available
            // so playing preview videos keep running without a frame glitch.
            const currentNode = container.children[targetIndex];
            if (currentNode !== entry.card) {
                const wasPlaying = Boolean(isMatch && video && !video.paused);
                if (typeof container.moveBefore === "function") {
                    container.moveBefore(entry.card, currentNode || null);
                } else {
                    container.insertBefore(entry.card, currentNode || null);
                }
                if (wasPlaying && video.paused && !mediaQueries.reducedMotion.matches) {
                    video.play().catch(() => {});
                }
            }
        });

        field?.classList.toggle("has-query", rawValue !== "");
        if (inlineClearButton) {
            inlineClearButton.hidden = rawValue === "";
        }
        if (statusText) {
            statusText.textContent = trimmedQuery ? `${matchedIds.length} of ${entries.length} publications shown` : "";
        }
        if (emptyState) {
            emptyState.hidden = matchedIds.length > 0;
            if (emptyTerm) emptyTerm.textContent = trimmedQuery;
            suggestions.renderEmptyRecovery(matchedIds.length === 0 ? trimmedQuery : "");
        }

        syncActiveAuthorLinks(trimmedQuery);
        syncAbstractSnippets(matchedSet, termsById, trimmedQuery);
        syncHighlights(matchedIds, termsById, trimmedQuery);
    }

    function animateFilterTransition(matchedIds, termsById, rawValue, trimmedQuery, anchorScrollY) {
        cancelAnimations();

        // Snapshot only cards currently in view when scroll position will not jump across sections.
        const willJump = anchorScrollY !== null && Math.abs(window.scrollY - anchorScrollY) > 2;
        const previousTopById = new Map();
        if (!willJump) {
            const viewportHeight = window.innerHeight;
            for (const entry of entries) {
                if (entry.card.hidden) continue;
                const rect = entry.card.getBoundingClientRect();
                if (rect.bottom > 0 && rect.top < viewportHeight) {
                    previousTopById.set(entry.id, rect.top);
                }
            }
        }

        updateDom(matchedIds, termsById, rawValue, trimmedQuery);

        if (anchorScrollY !== null && Math.abs(window.scrollY - anchorScrollY) > 1) {
            // Jump synchronously before paint so the search bar stays rock-steady at top regardless of result count.
            jumpToScrollY(anchorScrollY);
        }

        if (typeof Element.prototype.animate !== "function") return;

        if (matchedIds.length === 0) {
            animateEntrance(emptyState);
            return;
        }

        const viewportHeight = window.innerHeight;
        let entranceCount = 0;

        for (const id of matchedIds) {
            const entry = entryById.get(id);
            if (!entry || entry.card.hidden) continue;

            const rect = entry.card.getBoundingClientRect();
            if (rect.bottom <= 0 || rect.top >= viewportHeight) continue;

            const previousTop = previousTopById.get(id);
            if (previousTop === undefined) {
                animateEntrance(entry.card, Math.min(entranceCount * 24, 96));
                entranceCount++;
            } else {
                const deltaY = previousTop - rect.top;
                if (Math.abs(deltaY) > 1 && Math.abs(deltaY) < viewportHeight) {
                    trackAnimation(entry.card.animate(
                        [
                            { transform: `translateY(${deltaY}px)` },
                            { transform: "translateY(0)" }
                        ],
                        { duration: 280, easing: FLIP_EASING }
                    ));
                }
            }
        }
    }

    function applyFilter({ fromUserInput = false, updateUrl = true } = {}) {
        const rawValue = input.value;
        const trimmedQuery = rawValue.trim();
        const { matchedIds, termsById } = findMatches(trimmedQuery);
        const signature = matchedIds.join(",");
        const resultsChanged = signature !== previousSignature;
        previousSignature = signature;

        // Preserve at least one viewport below the Publications header while filtering so sparse
        // or empty results never collapse document height and pull earlier sections into view.
        publicationsSection?.classList.toggle("is-searching", trimmedQuery !== "");

        let anchorScrollY = null;
        if (fromUserInput && publicationsSection) {
            const searchAnchor = getSearchAnchorY();
            if (searchAnchor !== null) {
                const shouldAnchor = resultsChanged || (trimmedQuery !== "" && window.scrollY < searchAnchor - 2);
                if (shouldAnchor) {
                    anchorScrollY = searchAnchor;
                }
            }
        }

        if (fromUserInput && resultsChanged && !mediaQueries.reducedMotion.matches) {
            animateFilterTransition(matchedIds, termsById, rawValue, trimmedQuery, anchorScrollY);
        } else {
            cancelAnimations();
            updateDom(matchedIds, termsById, rawValue, trimmedQuery);
            if (anchorScrollY !== null && Math.abs(window.scrollY - anchorScrollY) > 1) {
                jumpToScrollY(anchorScrollY);
            }
        }

        if (updateUrl) {
            let dropPaperHash = false;
            if (fromUserInput && window.location.hash.length > 1) {
                const hashedCard = document.getElementById(window.location.hash.slice(1));
                if (hashedCard?.parentElement === container && hashedCard.hidden) {
                    dropPaperHash = true;
                }
            }
            syncQueryParam(trimmedQuery, { dropPaperHash });
        }
    }

    function focusPaperCard(card, { instant = false, pulse = true } = {}) {
        if (!card) return;
        // Collapse any previously open abstract first so targetY reflects the final post-collapse position.
        expandAbstract?.(card, { instantCloseOthers: true, instantExpand: instant });

        const stickyTop = stickyElement ? getStickyTopPx(stickyElement) : 24;
        const resultGap = mediaQueries.tablet.matches ? 16 : 20;
        const clearance = stickyTop + (dock?.offsetHeight ?? 46) + resultGap;
        const targetY = Math.max(0, Math.round(window.scrollY + card.getBoundingClientRect().top - clearance));

        window.scrollTo({
            top: targetY,
            behavior: instant || mediaQueries.reducedMotion.matches ? "instant" : "smooth"
        });
        stickyBar.syncStickyElevation();

        if (pulse && !mediaQueries.reducedMotion.matches) {
            card.classList.remove("is-spotlight-target");
            void card.offsetWidth;
            card.classList.add("is-spotlight-target");
            card.addEventListener("animationend", () => {
                card.classList.remove("is-spotlight-target");
            }, { once: true });
        }
    }

    function ensureCardVisible(card) {
        if (!card || !card.hidden) return;
        clearTimeout(debounceTimerId);
        input.value = "";
        suggestions.close();
        applyFilter({ fromUserInput: false, updateUrl: true });
    }

    const suggestions = createSpotlightSuggestions({
        dock,
        field,
        input,
        panel: suggestionsPanel,
        ghostPrefix,
        ghostSuffix,
        emptySuggestionsContainer: emptySuggestions,
        entries,
        entryById,
        searchIndex,
        findMatches,
        onSelectQuery(nextQuery, { keepOpen = false } = {}) {
            clearTimeout(debounceTimerId);
            input.value = nextQuery;
            applyFilter({ fromUserInput: true });
            if (keepOpen) {
                suggestions.update({ open: true });
            } else if (mediaQueries.touchDevice.matches) {
                input.blur();
            }
        },
        onSelectPaper(entry) {
            clearTimeout(debounceTimerId);
            applyFilter({ fromUserInput: true });
            if (mediaQueries.touchDevice.matches) {
                input.blur();
            }
            requestAnimationFrame(() => focusPaperCard(entry.card));
        }
    });

    function clearSearch({ focusWhenBlurred = !mediaQueries.touchDevice.matches } = {}) {
        const wasFocused = document.activeElement === input;
        clearTimeout(debounceTimerId);
        input.value = "";
        suggestions.close();
        applyFilter({ fromUserInput: true });
        if (wasFocused || focusWhenBlurred) {
            input.focus();
        }
    }

    // Keep focus stable on the input when clearing mid-typing, without forcing the phone keyboard open when dismissing results.
    inlineClearButton?.addEventListener("pointerdown", (event) => {
        if (document.activeElement === input) {
            event.preventDefault();
        }
    });
    inlineClearButton?.addEventListener("click", () => clearSearch());
    emptyClearButton?.addEventListener("click", () => clearSearch());

    container.addEventListener("click", (event) => {
        const link = event.target.closest("a.author-filter[data-author-filter]");
        if (!link) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        if (window.getSelection()?.toString().trim()) return;

        event.preventDefault();

        const authorName = link.dataset.authorFilter?.trim();
        if (!authorName) return;

        clearTimeout(debounceTimerId);
        suggestions.close();

        const activeAuthorKey = authorKeyByVariant.get(input.value.trim().toLowerCase());
        const isAlreadyActive = activeAuthorKey === authorName.toLowerCase();
        input.value = isAlreadyActive ? "" : authorName;
        applyFilter({ fromUserInput: true });

        if (document.activeElement === input && mediaQueries.touchDevice.matches) {
            input.blur();
        }
    });

    // On phones, dock the expanding search pill immediately so a smooth scroll never races the keyboard or URL bar.
    input.addEventListener("focus", () => {
        suggestions.update({ open: true });
        if (!mediaQueries.phone.matches) return;
        const searchAnchor = getSearchAnchorY();
        if (searchAnchor !== null && window.scrollY < searchAnchor - 4) {
            jumpToScrollY(searchAnchor);
        } else {
            stickyBar.syncStickyElevation();
        }
    });

    input.addEventListener("pointerdown", () => {
        if (document.activeElement === input && !suggestions.isOpen()) {
            suggestions.update({ open: true });
        }
    });

    input.addEventListener("blur", () => {
        suggestions.close();
    });

    input.addEventListener("input", () => {
        const hasValue = input.value !== "";
        field?.classList.toggle("has-query", hasValue);
        if (inlineClearButton) inlineClearButton.hidden = !hasValue;

        suggestions.update({ open: true });

        clearTimeout(debounceTimerId);
        debounceTimerId = setTimeout(() => applyFilter({ fromUserInput: true }), SEARCH_DEBOUNCE_MS);
    });

    input.addEventListener("keydown", (event) => {
        if (suggestions.handleKeyDown(event)) return;

        if (event.key === "Enter") {
            event.preventDefault();
            clearTimeout(debounceTimerId);
            suggestions.close();
            applyFilter({ fromUserInput: true });
            if (mediaQueries.touchDevice.matches) {
                input.blur();
            }
            return;
        }

        if (event.key !== "Escape") return;
        clearTimeout(debounceTimerId);
        suggestions.close();
        if (input.value !== "") {
            input.value = "";
            applyFilter({ fromUserInput: true });
        } else {
            input.blur();
        }
    });

    window.addEventListener("popstate", () => {
        const query = new URLSearchParams(window.location.search).get("q") || "";
        if (input.value !== query) {
            input.value = query;
            suggestions.close();
            applyFilter({ fromUserInput: false, updateUrl: false });
        }
    });

    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) {
        input.value = initialQuery;
        applyFilter({ fromUserInput: false, updateUrl: false });
        if (!hasInitialPaperHash) {
            requestAnimationFrame(() => {
                const anchorY = getSearchAnchorY();
                if (anchorY !== null) {
                    jumpToScrollY(anchorY);
                } else {
                    publicationsSection?.scrollIntoView({ behavior: "auto" });
                }
            });
        }
    } else if (input.value) {
        applyFilter({ fromUserInput: false, updateUrl: false });
    }

    return { ensureCardVisible, focusPaperCard };
}
