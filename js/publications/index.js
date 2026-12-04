import { mediaQueries } from "../media-queries.js";
import { initMediaLightbox } from "./lightbox.js";
import { initPublicationSearch } from "./search.js";
import { initLazyVideos } from "./video.js";

const ABSTRACT_DURATION_MS = 260;
const ABSTRACT_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

function evaluateAbstractEase(progress) {
    const clamped = Math.min(1, Math.max(0, progress));
    if (clamped === 0 || clamped === 1) return clamped;

    // Exact cubic-bezier(0.22, 1, 0.36, 1) matching ABSTRACT_EASING.
    const x1 = 0.22;
    const x2 = 0.36;
    let t = clamped;
    for (let i = 0; i < 5; i++) {
        const inv = 1 - t;
        const x = 3 * inv * inv * t * x1 + 3 * inv * t * t * x2 + t * t * t;
        const dx = 3 * inv * inv * x1 + 6 * inv * t * (x2 - x1) + 3 * t * t * (1 - x2);
        if (Math.abs(dx) < 1e-6) break;
        t = Math.min(1, Math.max(0, t - (x - clamped) / dx));
    }

    const inv = 1 - t;
    return 1 - inv * inv * inv;
}

function compensateAnchorScroll(anchorCard, applyMutation) {
    if (!anchorCard || anchorCard.hidden) {
        applyMutation();
        return;
    }

    const topBefore = anchorCard.getBoundingClientRect().top;
    applyMutation();
    const deltaY = anchorCard.getBoundingClientRect().top - topBefore;
    if (Math.abs(deltaY) > 0.25) {
        window.scrollTo({
            top: Math.max(0, window.scrollY + deltaY),
            behavior: "instant"
        });
    }
}

function initAbstractToggles(container) {
    const activeAnimations = new WeakMap();

    function clearDrawerInlineStyles(drawer) {
        drawer.style.height = "";
        drawer.style.opacity = "";
        drawer.style.visibility = "";
    }

    function stopDrawerAnimation(drawer) {
        const existing = activeAnimations.get(drawer);
        if (!existing) return;
        activeAnimations.delete(drawer);
        existing.cancel();
    }

    function setExpandedState(card, isExpanded) {
        card.classList.toggle("is-expanded", isExpanded);
        card.querySelector(".abstract-toggle")?.setAttribute("aria-expanded", String(isExpanded));
    }

    function collapseAnchoredDrawer(drawer, startHeight, startOpacity, anchorCard) {
        let frameId = 0;
        let cancelled = false;
        let pendingScrollDelta = 0;
        const startTime = performance.now();

        const controller = {
            cancel() {
                cancelled = true;
                if (frameId) {
                    cancelAnimationFrame(frameId);
                    frameId = 0;
                }
                clearDrawerInlineStyles(drawer);
            }
        };

        activeAnimations.set(drawer, controller);

        function applyAnchoredMutation(mutate, flushRemainder = false) {
            if (!anchorCard || anchorCard.hidden) {
                mutate();
                return;
            }

            const topBefore = anchorCard.getBoundingClientRect().top;
            mutate();
            pendingScrollDelta += anchorCard.getBoundingClientRect().top - topBefore;

            const scrollStep = flushRemainder ? Math.round(pendingScrollDelta) : Math.trunc(pendingScrollDelta);
            if (scrollStep !== 0) {
                const scrollBefore = window.scrollY;
                window.scrollTo({
                    top: Math.max(0, scrollBefore + scrollStep),
                    behavior: "instant"
                });
                pendingScrollDelta -= window.scrollY - scrollBefore;
            }
        }

        function step(now) {
            if (cancelled || activeAnimations.get(drawer) !== controller) return;

            const progress = Math.min(1, (now - startTime) / ABSTRACT_DURATION_MS);
            const remaining = 1 - evaluateAbstractEase(progress);

            if (progress >= 1) {
                activeAnimations.delete(drawer);
                applyAnchoredMutation(() => {
                    clearDrawerInlineStyles(drawer);
                }, true);
                return;
            }

            applyAnchoredMutation(() => {
                drawer.style.height = `${startHeight * remaining}px`;
                drawer.style.opacity = `${startOpacity * remaining}`;
            });
            frameId = requestAnimationFrame(step);
        }

        frameId = requestAnimationFrame(step);
    }

    function setCardExpanded(card, isExpanding, { instant = false, anchorCard = null } = {}) {
        const drawer = card.querySelector(".abstract-content");
        const inner = drawer?.querySelector(".abstract-inner");

        if (!drawer || !inner) {
            compensateAnchorScroll(anchorCard, () => {
                setExpandedState(card, isExpanding);
            });
            return;
        }

        const existing = activeAnimations.get(drawer);
        const startHeight = existing || !isExpanding ? drawer.getBoundingClientRect().height : 0;
        const computedOpacity = parseFloat(getComputedStyle(drawer).opacity);
        const startOpacity = existing || !isExpanding
            ? (Number.isFinite(computedOpacity) ? computedOpacity : (isExpanding ? 0 : 1))
            : 0;

        if (existing) {
            stopDrawerAnimation(drawer);
        }

        const shouldAnimate = !instant
            && !card.hidden
            && !mediaQueries.reducedMotion.matches
            && typeof drawer.animate === "function";

        if (!shouldAnimate) {
            compensateAnchorScroll(anchorCard, () => {
                clearDrawerInlineStyles(drawer);
                setExpandedState(card, isExpanding);
            });
            return;
        }

        if (!isExpanding && anchorCard) {
            if (startHeight <= 0.5) {
                compensateAnchorScroll(anchorCard, () => {
                    clearDrawerInlineStyles(drawer);
                    setExpandedState(card, false);
                });
                return;
            }

            // Lock the drawer's current dimensions before removing .is-expanded so layout never drops a frame.
            compensateAnchorScroll(anchorCard, () => {
                drawer.style.height = `${startHeight}px`;
                drawer.style.opacity = `${startOpacity}`;
                drawer.style.visibility = "visible";
                setExpandedState(card, false);
            });
            collapseAnchoredDrawer(drawer, startHeight, startOpacity, anchorCard);
            return;
        }

        setExpandedState(card, isExpanding);

        // Single synchronous measurement avoids per-frame intrinsic grid layout on long mobile abstracts.
        const endHeight = isExpanding ? inner.getBoundingClientRect().height : 0;
        const endOpacity = isExpanding ? 1 : 0;

        drawer.style.visibility = "visible";

        const animation = drawer.animate(
            [
                { height: `${startHeight}px`, opacity: startOpacity },
                { height: `${endHeight}px`, opacity: endOpacity }
            ],
            {
                duration: ABSTRACT_DURATION_MS,
                easing: ABSTRACT_EASING,
                fill: "forwards"
            }
        );

        activeAnimations.set(drawer, animation);

        animation.onfinish = () => {
            if (activeAnimations.get(drawer) !== animation) return;
            activeAnimations.delete(drawer);
            clearDrawerInlineStyles(drawer);
            animation.cancel();
        };

        animation.oncancel = () => {
            if (activeAnimations.get(drawer) === animation) {
                activeAnimations.delete(drawer);
            }
        };
    }

    function collapseOtherCards(targetCard, { instant = false, preserveAnchor = true } = {}) {
        const targetTop = targetCard.getBoundingClientRect().top;
        const openCards = Array.from(container.querySelectorAll(".publication-card.is-expanded"))
            .filter((openCard) => openCard !== targetCard);

        for (const openCard of openCards) {
            if (openCard.hidden) {
                setCardExpanded(openCard, false, { instant: true });
                continue;
            }

            const openRect = openCard.getBoundingClientRect();
            const isAboveTarget = openRect.top < targetTop;
            const isOffscreenAbove = isAboveTarget && openRect.bottom <= 0;

            setCardExpanded(openCard, false, {
                instant: instant || isOffscreenAbove,
                anchorCard: preserveAnchor && isAboveTarget ? targetCard : null
            });
        }
    }

    function toggleAbstract(card) {
        const isExpanding = !card.classList.contains("is-expanded");
        if (isExpanding) {
            collapseOtherCards(card);
        }
        setCardExpanded(card, isExpanding);
    }

    container.addEventListener("click", (event) => {
        if (event.target.closest("a, video[controls], [data-lightbox-trigger]")) return;
        if (window.getSelection()?.toString().trim()) return;

        const card = event.target.closest(".publication-card.is-expandable");
        if (!card) return;

        toggleAbstract(card);
    });

    return {
        expandAbstract(card, { instantCloseOthers = false, instantExpand = false } = {}) {
            if (!card?.classList.contains("is-expandable")) return;
            collapseOtherCards(card, {
                instant: instantCloseOthers,
                preserveAnchor: !instantCloseOthers
            });
            if (!card.classList.contains("is-expanded")) {
                setCardExpanded(card, true, { instant: instantExpand });
            }
        }
    };
}

function resolvePaperCardFromHash(container) {
    const rawHash = window.location.hash.replace(/^#/, "");
    if (!rawHash) return null;

    let slug = rawHash;
    try {
        slug = decodeURIComponent(rawHash);
    } catch {
        // Ignore malformed percent-encoding and try matching the raw hash.
    }

    const target = document.getElementById(slug);
    if (!target || target.parentElement !== container || !target.classList.contains("publication-card")) {
        return null;
    }
    return target;
}

async function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Fall through to execCommand fallback when clipboard API is blocked.
        }
    }

    try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        textarea.style.pointerEvents = "none";
        document.body.append(textarea);
        textarea.select();
        const copied = document.execCommand("copy");
        textarea.remove();
        return copied;
    } catch {
        return false;
    }
}

function initPaperDeepLinks(container, { ensureCardVisible, focusPaperCard }) {
    const copyResetTimers = new WeakMap();
    const copyStatusRegion = document.createElement("p");
    copyStatusRegion.className = "sr-only";
    copyStatusRegion.setAttribute("role", "status");
    copyStatusRegion.setAttribute("aria-live", "polite");
    container.after(copyStatusRegion);

    container.addEventListener("click", (event) => {
        const permalink = event.target.closest("a.paper-permalink");
        if (!permalink) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;

        event.preventDefault();

        const card = permalink.closest(".publication-card");
        const slug = card?.id;
        if (!slug) return;

        const nextUrl = `${window.location.pathname}${window.location.search}#${slug}`;
        const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (nextUrl !== currentUrl) {
            window.history.replaceState(null, "", nextUrl);
        }

        const canonicalUrl = `${window.location.origin}${window.location.pathname}#${slug}`;
        const title = card.querySelector(".publication-title")?.textContent.trim() || slug;

        copyTextToClipboard(canonicalUrl).then((copied) => {
            if (!copied) return;
            const previousTimer = copyResetTimers.get(permalink);
            if (previousTimer) clearTimeout(previousTimer);

            permalink.classList.add("is-copied");
            permalink.title = "Link copied";
            copyStatusRegion.textContent = `Copied link to ${title}`;

            copyResetTimers.set(permalink, setTimeout(() => {
                permalink.classList.remove("is-copied");
                permalink.title = "Copy link";
                copyResetTimers.delete(permalink);
            }, 1800));
        });
    });

    function navigateToHashPaper({ instant = false } = {}) {
        const card = resolvePaperCardFromHash(container);
        if (!card) return false;

        ensureCardVisible(card);
        requestAnimationFrame(() => {
            focusPaperCard(card, { instant });
        });
        return true;
    }

    window.addEventListener("hashchange", () => {
        navigateToHashPaper({ instant: false });
    });

    navigateToHashPaper({ instant: true });
}

/** Wires abstract toggles, paper deep-links, lazy video playback, the media lightbox, and publication search. */
export function initPublications({ closeNavMenu }) {
    const container = document.getElementById("publications-container");
    if (!container) return;

    const { expandAbstract } = initAbstractToggles(container);
    initLazyVideos(container);
    initMediaLightbox(container);
    const hasInitialPaperHash = Boolean(resolvePaperCardFromHash(container));
    const searchApi = initPublicationSearch(container, {
        closeNavMenu,
        expandAbstract,
        hasInitialPaperHash
    });
    initPaperDeepLinks(container, searchApi);
}
