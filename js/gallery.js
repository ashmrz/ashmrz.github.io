import { mediaQueries } from "./media-queries.js";
import { initLazyVideos } from "./publications/video.js";

const EDGE_THRESHOLD_PX = 2;
const EDGE_FADE_RAMP_PX = 48;

/**
 * Wires horizontal scroll edge fades, prev/next controls, and lazy muted autoplay
 * video loading for the Gallery section.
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
        const leftStrength = canScrollLeft ? Math.min(1, scroller.scrollLeft / EDGE_FADE_RAMP_PX) : 0;
        const rightStrength = canScrollRight ? Math.min(1, remainingRight / EDGE_FADE_RAMP_PX) : 0;

        shell.style.setProperty("--edge-fade-left", leftStrength.toFixed(3));
        shell.style.setProperty("--edge-fade-right", rightStrength.toFixed(3));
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

    scroller.addEventListener("scroll", scheduleIndicatorUpdate, { passive: true });

    const resizeObserver = new ResizeObserver(scheduleIndicatorUpdate);
    resizeObserver.observe(scroller);
    resizeObserver.observe(feed);

    controls?.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-scroll]");
        if (!button || button.getAttribute("aria-disabled") === "true") return;

        const scrollDistance = Math.max(280, Math.round(scroller.clientWidth * 0.72));
        scroller.scrollBy({
            left: Number(button.dataset.scroll) * scrollDistance,
            behavior: mediaQueries.reducedMotion.matches ? "auto" : "smooth"
        });
    });

    initLazyVideos(feed);
    updateScrollIndicators();
}
