import { mediaQueries } from "./media-queries.js";
import { initLazyVideos } from "./publications/video.js";

const EDGE_THRESHOLD_PX = 2;

/**
 * Wires horizontal scroll prev/next controls and lazy muted autoplay video
 * loading for the Gallery section.
 */
export function initGallery() {
    const shell = document.getElementById("gallery-shell");
    const scroller = document.getElementById("gallery-scroll");
    const feed = document.getElementById("gallery-feed");

    if (!shell || !scroller || !feed) return;

    const controls = document.getElementById("gallery-controls");
    const previousButton = controls?.querySelector('[data-scroll="-1"]');
    const nextButton = controls?.querySelector('[data-scroll="1"]');
    let frameId = 0;

    function updateScrollIndicators() {
        frameId = 0;
        const maxScrollLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
        const remainingRight = Math.max(0, maxScrollLeft - scroller.scrollLeft);
        const canScrollLeft = scroller.scrollLeft > EDGE_THRESHOLD_PX;
        const canScrollRight = remainingRight > EDGE_THRESHOLD_PX;

        shell.classList.toggle("can-scroll-left", canScrollLeft);
        shell.classList.toggle("can-scroll-right", canScrollRight);

        if (!controls || !previousButton || !nextButton) return;

        const overflows = maxScrollLeft > EDGE_THRESHOLD_PX;
        controls.hidden = !overflows;
        shell.classList.toggle("has-controls", overflows);
        previousButton.setAttribute("aria-disabled", String(!canScrollLeft));
        nextButton.setAttribute("aria-disabled", String(!canScrollRight));
    }

    function scheduleIndicatorUpdate() {
        if (frameId) return;
        frameId = requestAnimationFrame(updateScrollIndicators);
    }

    function resolveTargetScrollLeft(direction) {
        const maxScrollLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
        const currentLeft = scroller.scrollLeft;
        const fallbackStep = Math.max(240, Math.round(scroller.clientWidth * 0.72));
        const items = Array.from(feed.querySelectorAll(".gallery-item"));

        if (direction > 0) {
            const nextItem = items.find((item) => item.offsetLeft > currentLeft + EDGE_THRESHOLD_PX);
            if (nextItem) {
                return Math.min(maxScrollLeft, nextItem.offsetLeft);
            }
            return Math.min(maxScrollLeft, currentLeft + fallbackStep);
        }

        const previousItem = [...items]
            .reverse()
            .find((item) => item.offsetLeft < currentLeft - EDGE_THRESHOLD_PX);
        if (previousItem && currentLeft - previousItem.offsetLeft <= scroller.clientWidth) {
            return Math.max(0, previousItem.offsetLeft);
        }
        return Math.max(0, currentLeft - fallbackStep);
    }

    scroller.addEventListener("scroll", scheduleIndicatorUpdate, { passive: true });

    const resizeObserver = new ResizeObserver(scheduleIndicatorUpdate);
    resizeObserver.observe(scroller);
    resizeObserver.observe(feed);

    controls?.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-scroll]");
        if (!button || button.getAttribute("aria-disabled") === "true") return;

        scroller.scrollTo({
            left: resolveTargetScrollLeft(Number(button.dataset.scroll)),
            behavior: mediaQueries.reducedMotion.matches ? "auto" : "smooth"
        });
    });

    initLazyVideos(feed);
    updateScrollIndicators();
}
