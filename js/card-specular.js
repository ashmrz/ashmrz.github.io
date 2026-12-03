import { mediaQueries, onMediaChange } from "./media-queries.js";

const FINE_POINTER_QUERY = window.matchMedia("(hover: hover) and (pointer: fine)");
const CARD_SELECTOR = ".surface-card";

/**
 * Tracks pointer position on desktop glass cards so the 1px specular rim
 * catches directional light cleanly without layout thrashing.
 */
export function initCardSpecular() {
    let activeCard = null;
    let activeRect = null;
    let frameId = 0;
    let pendingClientX = 0;
    let pendingClientY = 0;

    function isEnabled() {
        return FINE_POINTER_QUERY.matches && !mediaQueries.reducedMotion.matches;
    }

    function clearActiveCard() {
        if (frameId) {
            cancelAnimationFrame(frameId);
            frameId = 0;
        }
        if (activeCard) {
            activeCard.classList.remove("is-specular-active");
            activeCard = null;
        }
        activeRect = null;
    }

    function invalidateRect() {
        activeRect = null;
    }

    function paintSpecular() {
        frameId = 0;
        if (!activeCard) return;

        if (!activeRect) {
            activeRect = activeCard.getBoundingClientRect();
        }

        const x = Math.round(pendingClientX - activeRect.left);
        const y = Math.round(pendingClientY - activeRect.top);
        activeCard.style.setProperty("--specular-x", `${x}px`);
        activeCard.style.setProperty("--specular-y", `${y}px`);
    }

    function handlePointerMove(event) {
        if (!isEnabled() || event.pointerType === "touch") {
            clearActiveCard();
            return;
        }

        const target = event.target instanceof Element ? event.target.closest(CARD_SELECTOR) : null;
        if (!target) {
            clearActiveCard();
            return;
        }

        if (target !== activeCard) {
            clearActiveCard();
            activeCard = target;
            activeRect = target.getBoundingClientRect();
            activeCard.classList.add("is-specular-active");
        }

        pendingClientX = event.clientX;
        pendingClientY = event.clientY;

        if (!frameId) {
            frameId = requestAnimationFrame(paintSpecular);
        }
    }

    document.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerleave", clearActiveCard);
    window.addEventListener("blur", clearActiveCard);
    window.addEventListener("scroll", invalidateRect, { passive: true });
    window.addEventListener("resize", invalidateRect, { passive: true });

    onMediaChange(mediaQueries.reducedMotion, () => {
        if (!isEnabled()) clearActiveCard();
    });
    onMediaChange(FINE_POINTER_QUERY, () => {
        if (!isEnabled()) clearActiveCard();
    });
}
