import { mediaQueries } from "../media-queries.js";

const MAX_QUERY_SUGGESTIONS = 3;
const MAX_PAPER_SUGGESTIONS = 3;
const OPEN_DURATION_MS = 310;
const RESIZE_DURATION_MS = 210;
const CLOSE_DURATION_MS = 230;
const CONTENT_IN_DURATION_MS = 240;
const CONTENT_OUT_DURATION_MS = 130;
const SPOTLIGHT_EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const SPOTLIGHT_EASE_IN = "cubic-bezier(0.32, 0, 0.2, 1)";

const SVG_NS = "http://www.w3.org/2000/svg";
const MAGNIFYING_GLASS_PATH = "M416 208c0 45.9-14.9 88.3-40 122.7L502.6 457.4c12.5 12.5 12.5 32.8 0 45.3s-32.8 12.5-45.3 0L330.7 376c-34.4 25.2-76.8 40-122.7 40C93.1 416 0 322.9 0 208S93.1 0 208 0S416 93.1 416 208zM208 352a144 144 0 1 0 0-288 144 144 0 1 0 0 288z";

const CURATED_PHRASES = [
    "Cosmos",
    "World Models",
    "World Simulation",
    "Physical AI",
    "Gaussian Splatting",
    "Video Editing",
    "Video Generation",
    "View Synthesis",
    "Egocentric",
    "Diffusion",
    "Inpainting",
    "Ray Tracing",
    "Camera Control",
    "Bullet-Time",
    "Streaming",
    "4D Generation",
    "Neural Rendering",
    "Oral",
    "Spotlight"
];

const QUERY_SYNONYMS = new Map([
    ["3dgs", "gaussian splatting"],
    ["v2v", "video editing"],
    ["wfm", "world models"],
    ["wfms", "world models"],
    ["nvs", "view synthesis"],
    ["inpaint", "inpainting"],
    ["splat", "splatting"]
]);

function createSearchGlyph() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "icon");
    svg.setAttribute("viewBox", "0 0 512 512");
    svg.setAttribute("width", "1em");
    svg.setAttribute("height", "1em");
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", MAGNIFYING_GLASS_PATH);
    svg.append(path);
    return svg;
}

function normalizePhrase(value) {
    return value.trim().replace(/\s+/g, " ");
}

function editDistance(a, b) {
    const m = a.length;
    const n = b.length;
    if (Math.abs(m - n) > 3) return 4;

    const prev = Array.from({ length: n + 1 }, (_, j) => j);
    const curr = new Array(n + 1);

    for (let i = 1; i <= m; i++) {
        curr[0] = i;
        for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        }
        for (let j = 0; j <= n; j++) prev[j] = curr[j];
    }

    return prev[n];
}

/**
 * Expands well-known domain shorthand tokens (for example `3dgs` -> `gaussian splatting`)
 * into alternate search queries so abbreviations rank alongside full terms.
 */
export function getSynonymQueries(query) {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return [];

    const direct = QUERY_SYNONYMS.get(normalized);
    if (direct) return [direct];

    const tokens = normalized.split(/\s+/);
    let expanded = false;
    const mapped = tokens.map((token) => {
        const alias = QUERY_SYNONYMS.get(token);
        if (!alias) return token;
        expanded = true;
        return alias;
    });

    return expanded ? [mapped.join(" ")] : [];
}

function buildVocabulary(entries, findMatches) {
    const phraseMap = new Map();

    function addPhrase(raw, weight) {
        const clean = normalizePhrase(raw);
        if (clean.length < 2) return;
        const key = clean.toLowerCase();
        const existing = phraseMap.get(key);
        if (!existing || weight > existing.weight) {
            phraseMap.set(key, { text: clean, lower: key, weight });
        }
    }

    for (const phrase of CURATED_PHRASES) {
        if (findMatches(phrase).matchedIds.length > 0) {
            addPhrase(phrase, 10);
        }
    }

    for (const entry of entries) {
        if (entry.venueBase) addPhrase(entry.venueBase, 8);
        if (entry.venueHonor) addPhrase(entry.venueHonor, 9);

        // Short project acronym or lead title phrase before ":" (for example "EgoPlay", "3DGUT").
        const colonIndex = entry.title.indexOf(":");
        if (colonIndex > 1 && colonIndex <= 28) {
            addPhrase(entry.title.slice(0, colonIndex), 9);
        }

        // Individual canonical co-authors (unifying middle-initial and name-order variants).
        const candidateAuthors = Array.isArray(entry.coAuthors) && entry.coAuthors.length > 0
            ? entry.coAuthors
            : entry.authors.split(",").map((rawAuthor) => rawAuthor.replace(/[*†‡()]/g, "").trim());
        for (const cleaned of candidateAuthors) {
            if (cleaned.length >= 4 && cleaned.length <= 32 && !/including/i.test(cleaned)) {
                addPhrase(cleaned, 5);
            }
        }
    }

    return Array.from(phraseMap.values()).sort((a, b) => b.weight - a.weight || a.text.length - b.text.length);
}

function appendHighlightedQuery(container, suggestion, typedQuery) {
    const trimmed = typedQuery.trim();
    const lowerSuggestion = suggestion.toLowerCase();
    const lowerTyped = trimmed.toLowerCase();

    if (lowerTyped && lowerSuggestion.startsWith(lowerTyped)) {
        const prefix = document.createTextNode(suggestion.slice(0, trimmed.length));
        const suffix = document.createElement("strong");
        suffix.textContent = suggestion.slice(trimmed.length);
        container.append(prefix, suffix);
        return;
    }

    const matchIndex = lowerTyped ? lowerSuggestion.indexOf(lowerTyped) : -1;
    if (matchIndex >= 0) {
        container.append(
            document.createTextNode(suggestion.slice(0, matchIndex)),
            Object.assign(document.createElement("strong"), {
                textContent: suggestion.slice(matchIndex, matchIndex + trimmed.length)
            }),
            document.createTextNode(suggestion.slice(matchIndex + trimmed.length))
        );
        return;
    }

    const strong = document.createElement("strong");
    strong.textContent = suggestion;
    container.append(strong);
}

/**
 * Coordinates macOS Tahoe Spotlight-style unified morphing glass suggestions as you type,
 * inline ghost type-ahead, typo recovery, and WAI-ARIA 1.2 combobox keyboard navigation.
 */
export function createSpotlightSuggestions({
    dock,
    field,
    input,
    panel,
    ghostPrefix,
    ghostSuffix,
    emptySuggestionsContainer,
    entries,
    entryById,
    searchIndex,
    findMatches,
    onSelectQuery,
    onSelectPaper
}) {
    const phrases = buildVocabulary(entries, findMatches);
    let renderedOptions = [];
    let activeIndex = -1;
    let currentGhostFull = "";
    let isOpen = false;
    let heightAnimation = null;
    let contentAnimation = null;
    let transitionToken = 0;

    function getCollapsedHeight() {
        return dock?.offsetHeight || 46;
    }

    function cancelSheetAnimations() {
        if (heightAnimation) {
            heightAnimation.cancel();
            heightAnimation = null;
        }
        if (contentAnimation) {
            contentAnimation.cancel();
            contentAnimation = null;
        }
    }

    function clearGhost() {
        currentGhostFull = "";
        if (ghostPrefix) ghostPrefix.textContent = "";
        if (ghostSuffix) ghostSuffix.textContent = "";
    }

    function computeQuerySuggestions(rawQuery) {
        const trimmed = rawQuery.trim();
        const lower = trimmed.toLowerCase();
        if (!lower) return [];

        const seen = new Set([lower]);
        const suggestions = [];

        function pushSuggestion(text, kind = "complete") {
            const clean = normalizePhrase(text);
            const key = clean.toLowerCase();
            if (!clean || seen.has(key)) return;
            if (findMatches(clean).matchedIds.length === 0) return;
            seen.add(key);
            suggestions.push({ text: clean, kind });
        }

        // 1. Direct shorthand synonym expansion (for example "3dgs" -> "Gaussian Splatting").
        const synonym = QUERY_SYNONYMS.get(lower);
        if (synonym) {
            const canonical = phrases.find((phrase) => phrase.lower === synonym)?.text || synonym;
            pushSuggestion(canonical, "synonym");
        }

        // 2. High-signal prefix matches from curated topics, project acronyms, venues, and authors.
        for (const phrase of phrases) {
            if (suggestions.length >= MAX_QUERY_SUGGESTIONS) break;
            if (phrase.lower.startsWith(lower) && phrase.lower !== lower) {
                pushSuggestion(phrase.text, "complete");
            }
        }

        // 3. Word-interior matches from high-signal vocabulary (for example "splat" -> "Gaussian Splatting").
        if (suggestions.length < MAX_QUERY_SUGGESTIONS && lower.length >= 3) {
            for (const phrase of phrases) {
                if (suggestions.length >= MAX_QUERY_SUGGESTIONS) break;
                if (phrase.lower.includes(lower)) {
                    pushSuggestion(phrase.text, "complete");
                }
            }
        }

        // 4. Corpus index fallback only when high-signal vocabulary yields fewer than two suggestions.
        if (suggestions.length < 2) {
            const queryTokenCount = lower.split(/\s+/).filter(Boolean).length;
            const auto = searchIndex.autoSuggest(trimmed, {
                prefix: true,
                fuzzy: (term) => (term.length >= 4 ? 0.25 : false),
                combineWith: "AND"
            });

            for (const item of auto) {
                if (suggestions.length >= MAX_QUERY_SUGGESTIONS) break;
                const terms = Array.isArray(item.terms) ? item.terms : item.suggestion.split(/\s+/);
                if (terms.length > queryTokenCount) continue;
                const clean = normalizePhrase(item.suggestion);
                const cleanLower = clean.toLowerCase();
                // Skip bare single-word duplicates of an already-listed phrase (for example "gaussian" beside "Gaussian Splatting").
                if (suggestions.some((existing) => existing.text.toLowerCase().startsWith(`${cleanLower} `))) {
                    continue;
                }
                const isCorrection = !cleanLower.startsWith(lower);
                pushSuggestion(clean, isCorrection ? "correction" : "complete");
            }
        }

        return suggestions;
    }

    function getSpellingSuggestions(rawQuery, maxResults = 2) {
        const lower = rawQuery.trim().toLowerCase();
        if (lower.length < 3) return [];

        const scored = [];
        const maxAllowed = lower.length <= 4 ? 1 : lower.length <= 8 ? 2 : 3;

        for (const phrase of phrases) {
            const words = phrase.lower.split(/\s+/);
            const targets = [phrase.lower, ...words];
            let bestDist = Infinity;
            for (const target of targets) {
                if (Math.abs(target.length - lower.length) > maxAllowed) continue;
                const dist = editDistance(lower, target);
                if (dist > 0 && dist <= maxAllowed && dist < bestDist) {
                    bestDist = dist;
                }
            }
            if (bestDist <= maxAllowed) {
                scored.push({ text: phrase.text, lower: phrase.lower, dist: bestDist, weight: phrase.weight });
            }
        }

        scored.sort((a, b) => a.dist - b.dist || b.weight - a.weight || a.text.length - b.text.length);

        const results = [];
        const seen = new Set();
        for (const candidate of scored) {
            if (results.length >= maxResults) break;
            if (seen.has(candidate.lower)) continue;
            if (findMatches(candidate.text).matchedIds.length > 0) {
                seen.add(candidate.lower);
                results.push(candidate.text);
            }
        }

        if (results.length === 0) {
            const relaxed = searchIndex.autoSuggest(rawQuery.trim(), {
                prefix: false,
                fuzzy: 0.45,
                combineWith: "OR"
            });
            for (const item of relaxed) {
                if (results.length >= maxResults) break;
                const terms = Array.isArray(item.terms) ? item.terms : item.suggestion.split(/\s+/);
                const candidate = terms[0];
                if (candidate && !seen.has(candidate.toLowerCase()) && findMatches(candidate).matchedIds.length > 0) {
                    seen.add(candidate.toLowerCase());
                    results.push(candidate);
                }
            }
        }

        return results;
    }

    function syncGhost(rawValue, querySuggestions) {
        if (!ghostPrefix || !ghostSuffix || document.activeElement !== input) {
            clearGhost();
            return;
        }

        const hasTrailingSpace = /\s$/.test(rawValue);
        const trimmed = rawValue.trim();
        const atEnd = input.selectionStart === rawValue.length && input.selectionEnd === rawValue.length;

        if (trimmed.length < 2 || hasTrailingSpace || !atEnd || input.scrollWidth > input.clientWidth + 2) {
            clearGhost();
            return;
        }

        const lower = rawValue.toLowerCase();
        const match = querySuggestions.find(
            (item) => item.kind === "complete" && item.text.toLowerCase().startsWith(lower) && item.text.length > rawValue.length
        );

        if (!match) {
            clearGhost();
            return;
        }

        currentGhostFull = rawValue + match.text.slice(rawValue.length);
        ghostPrefix.textContent = rawValue;
        ghostSuffix.textContent = match.text.slice(rawValue.length);
    }

    function setActiveIndex(nextIndex) {
        activeIndex = nextIndex;
        renderedOptions.forEach((option, index) => {
            const selected = index === activeIndex;
            option.element.setAttribute("aria-selected", String(selected));
            if (selected) {
                option.element.scrollIntoView({ block: "nearest" });
            }
        });

        if (activeIndex >= 0 && renderedOptions[activeIndex]) {
            input.setAttribute("aria-activedescendant", renderedOptions[activeIndex].element.id);
        } else {
            input.removeAttribute("aria-activedescendant");
        }
    }

    function finalizeClose() {
        field?.classList.remove("is-open", "is-closing");
        if (field) {
            field.style.removeProperty("height");
        }
        if (panel) {
            panel.hidden = true;
            panel.replaceChildren();
        }
    }

    function close({ immediate = false } = {}) {
        const wasVisible = isOpen || Boolean(field?.classList.contains("is-open")) || Boolean(field?.classList.contains("is-closing"));
        isOpen = false;
        activeIndex = -1;
        renderedOptions = [];
        clearGhost();
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");

        if (!wasVisible && panel?.hidden) return;

        const token = ++transitionToken;

        if (immediate || mediaQueries.reducedMotion.matches || !field || !panel || typeof field.animate !== "function") {
            cancelSheetAnimations();
            finalizeClose();
            return;
        }

        const currentHeight = Math.round(field.getBoundingClientRect().height);
        const pillHeight = getCollapsedHeight();
        cancelSheetAnimations();

        if (currentHeight <= pillHeight + 2) {
            finalizeClose();
            return;
        }

        field.classList.add("is-closing");
        field.classList.remove("is-open");

        contentAnimation = panel.animate(
            [
                { opacity: 1, transform: "translateY(0)", filter: "blur(0px)" },
                { opacity: 0, transform: "translateY(-4px)", filter: "blur(4px)" }
            ],
            { duration: CONTENT_OUT_DURATION_MS, easing: SPOTLIGHT_EASE_IN, fill: "forwards" }
        );

        heightAnimation = field.animate(
            [
                { height: `${currentHeight}px` },
                { height: `${pillHeight}px` }
            ],
            { duration: CLOSE_DURATION_MS, easing: SPOTLIGHT_EASE_IN, fill: "forwards" }
        );

        heightAnimation.onfinish = () => {
            if (token !== transitionToken) return;
            cancelSheetAnimations();
            finalizeClose();
        };
    }

    function createGroup(id, labelText) {
        const group = document.createElement("div");
        group.className = "search-suggestions-group";
        group.setAttribute("role", "group");
        group.setAttribute("aria-labelledby", id);

        const label = document.createElement("div");
        label.className = "search-suggestions-label";
        label.id = id;
        label.setAttribute("role", "presentation");
        label.textContent = labelText;

        group.append(label);
        return group;
    }

    function registerOption(element, action) {
        const index = renderedOptions.length;
        element.id = `search-opt-${index}`;
        element.setAttribute("role", "option");
        element.setAttribute("tabindex", "-1");
        element.setAttribute("aria-selected", "false");
        element.addEventListener("pointerdown", (event) => {
            event.preventDefault();
        });
        element.addEventListener("click", () => {
            action();
        });
        renderedOptions.push({ element, action });
    }

    function renderTypingState(rawValue) {
        const trimmed = rawValue.trim();
        const { matchedIds } = findMatches(trimmed);
        const querySuggestions = computeQuerySuggestions(trimmed);
        syncGhost(rawValue, querySuggestions);

        const fragments = [];

        // Zero hits: only morph open if we have high-confidence spelling recovery suggestions.
        if (matchedIds.length === 0) {
            const corrections = getSpellingSuggestions(trimmed, 2);
            if (corrections.length === 0) return [];

            const correctionGroup = createGroup("search-group-correction", "Did you mean");
            for (const correction of corrections) {
                const row = document.createElement("button");
                row.type = "button";
                row.className = "search-option search-option--query";

                const iconWrap = document.createElement("span");
                iconWrap.className = "search-option-icon";
                iconWrap.append(createSearchGlyph());

                const querySpan = document.createElement("span");
                querySpan.className = "search-option-query";
                const strong = document.createElement("strong");
                strong.textContent = correction;
                querySpan.append(strong);

                row.append(iconWrap, querySpan);
                registerOption(row, () => {
                    onSelectQuery(correction);
                    close();
                });
                correctionGroup.append(row);
            }
            return [correctionGroup];
        }

        if (querySuggestions.length > 0) {
            const queryGroup = createGroup("search-group-queries", "Suggestions");
            for (const suggestion of querySuggestions) {
                const row = document.createElement("button");
                row.type = "button";
                row.className = "search-option search-option--query";

                const iconWrap = document.createElement("span");
                iconWrap.className = "search-option-icon";
                iconWrap.append(createSearchGlyph());

                const querySpan = document.createElement("span");
                querySpan.className = "search-option-query";
                appendHighlightedQuery(querySpan, suggestion.text, trimmed);

                row.append(iconWrap, querySpan);

                if (suggestion.kind === "correction") {
                    const badge = document.createElement("span");
                    badge.className = "search-option-badge";
                    badge.textContent = "Correction";
                    row.append(badge);
                }

                registerOption(row, () => {
                    onSelectQuery(suggestion.text);
                    close();
                });
                queryGroup.append(row);
            }
            fragments.push(queryGroup);
        }

        const topEntries = matchedIds
            .slice(0, MAX_PAPER_SUGGESTIONS)
            .map((id) => entryById.get(id))
            .filter(Boolean);

        if (topEntries.length > 0) {
            const papersGroup = createGroup("search-group-papers", "Top Hits");
            for (const entry of topEntries) {
                const row = document.createElement("button");
                row.type = "button";
                row.className = "search-option search-option--paper";

                if (entry.thumbSrc) {
                    const thumb = document.createElement("img");
                    thumb.className = "search-option-thumb";
                    thumb.src = entry.thumbSrc;
                    thumb.alt = "";
                    thumb.width = 44;
                    thumb.height = 25;
                    thumb.decoding = "async";
                    row.append(thumb);
                } else {
                    const fallback = document.createElement("span");
                    fallback.className = "search-option-thumb search-option-thumb--fallback";
                    fallback.setAttribute("aria-hidden", "true");
                    fallback.textContent = "•";
                    row.append(fallback);
                }

                const textWrap = document.createElement("span");
                textWrap.className = "search-option-paper";

                const titleEl = document.createElement("span");
                titleEl.className = "search-option-title";
                titleEl.textContent = entry.title;

                const metaEl = document.createElement("span");
                metaEl.className = "search-option-meta";
                metaEl.textContent = entry.venueHonor
                    ? `${entry.venueBase} · ${entry.venueHonor}`
                    : entry.venueBase;

                textWrap.append(titleEl, metaEl);

                const actionHint = document.createElement("span");
                actionHint.className = "search-option-action";
                actionHint.setAttribute("aria-hidden", "true");
                actionHint.textContent = "›";

                row.append(textWrap, actionHint);

                registerOption(row, () => {
                    close();
                    onSelectPaper(entry);
                });
                papersGroup.append(row);
            }
            fragments.push(papersGroup);
        }

        return fragments;
    }

    function update({ open = document.activeElement === input } = {}) {
        if (!panel) return;
        const rawValue = input.value;
        if (!open || rawValue.trim() === "") {
            close();
            return;
        }

        renderedOptions = [];
        activeIndex = -1;
        input.removeAttribute("aria-activedescendant");

        const groups = renderTypingState(rawValue);
        if (groups.length === 0) {
            close();
            return;
        }

        const token = ++transitionToken;
        const wasOpen = isOpen;
        const wasClosing = Boolean(field?.classList.contains("is-closing"));
        const pillHeight = getCollapsedHeight();
        const startHeight = (wasOpen || wasClosing) && field
            ? Math.round(field.getBoundingClientRect().height)
            : pillHeight;

        cancelSheetAnimations();
        field?.classList.remove("is-closing");
        field?.classList.add("is-open");
        panel.replaceChildren(...groups);
        panel.hidden = false;
        isOpen = true;
        input.setAttribute("aria-expanded", "true");

        if (mediaQueries.reducedMotion.matches || !field || typeof field.animate !== "function") {
            field?.style.removeProperty("height");
            return;
        }

        field.style.removeProperty("height");
        const targetHeight = Math.round(field.offsetHeight);

        if (Math.abs(targetHeight - startHeight) > 2) {
            heightAnimation = field.animate(
                [
                    { height: `${startHeight}px` },
                    { height: `${targetHeight}px` }
                ],
                {
                    duration: wasOpen ? RESIZE_DURATION_MS : OPEN_DURATION_MS,
                    easing: SPOTLIGHT_EASE_OUT
                }
            );
            heightAnimation.onfinish = () => {
                if (token !== transitionToken) return;
                heightAnimation = null;
            };
        }

        if (!wasOpen) {
            contentAnimation = panel.animate(
                [
                    { opacity: 0, transform: "translateY(-6px)", filter: "blur(5px)" },
                    { opacity: 1, transform: "translateY(0)", filter: "blur(0px)" }
                ],
                {
                    duration: CONTENT_IN_DURATION_MS,
                    delay: 35,
                    easing: SPOTLIGHT_EASE_OUT,
                    fill: "backwards"
                }
            );
            contentAnimation.onfinish = () => {
                if (token !== transitionToken) return;
                contentAnimation = null;
            };
        }
    }

    function renderEmptyRecovery(trimmedQuery) {
        if (!emptySuggestionsContainer) return;

        emptySuggestionsContainer.replaceChildren();
        if (!trimmedQuery) {
            emptySuggestionsContainer.hidden = true;
            return;
        }

        const corrections = getSpellingSuggestions(trimmedQuery, 3);
        if (corrections.length === 0) {
            emptySuggestionsContainer.hidden = true;
            return;
        }

        const hint = document.createElement("span");
        hint.className = "publication-empty-hint";
        hint.textContent = "Did you mean:";
        emptySuggestionsContainer.append(hint);

        for (const label of corrections) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "search-chip";
            button.textContent = label;
            button.addEventListener("click", () => {
                onSelectQuery(label);
            });
            emptySuggestionsContainer.append(button);
        }

        emptySuggestionsContainer.hidden = false;
    }

    function acceptGhostCompletion() {
        if (!currentGhostFull || currentGhostFull.length <= input.value.length) return false;
        const accepted = currentGhostFull;
        clearGhost();
        onSelectQuery(accepted, { keepOpen: true });
        return true;
    }

    function handleKeyDown(event) {
        if (event.key === "Tab" && !event.shiftKey && currentGhostFull) {
            event.preventDefault();
            acceptGhostCompletion();
            return true;
        }

        if (
            event.key === "ArrowRight" &&
            currentGhostFull &&
            input.selectionStart === input.value.length &&
            input.selectionEnd === input.value.length
        ) {
            event.preventDefault();
            acceptGhostCompletion();
            return true;
        }

        if (!isOpen || renderedOptions.length === 0) return false;

        if (event.key === "ArrowDown") {
            event.preventDefault();
            const next = activeIndex + 1 >= renderedOptions.length ? 0 : activeIndex + 1;
            setActiveIndex(next);
            return true;
        }

        if (event.key === "ArrowUp") {
            event.preventDefault();
            const next = activeIndex <= 0 ? renderedOptions.length - 1 : activeIndex - 1;
            setActiveIndex(next);
            return true;
        }

        if (event.key === "Enter" && activeIndex >= 0 && renderedOptions[activeIndex]) {
            event.preventDefault();
            renderedOptions[activeIndex].action();
            return true;
        }

        if (event.key === "Escape" && isOpen) {
            event.preventDefault();
            close();
            return true;
        }

        return false;
    }

    panel?.addEventListener("pointerdown", (event) => {
        if (!event.target.closest("button")) {
            event.preventDefault();
        }
    });

    function syncCaretGhost() {
        if (!currentGhostFull) return;
        const atEnd = input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
        if (!atEnd) clearGhost();
    }

    input.addEventListener("keyup", syncCaretGhost);
    input.addEventListener("click", syncCaretGhost);

    return {
        update,
        close,
        handleKeyDown,
        renderEmptyRecovery,
        isOpen: () => isOpen
    };
}
