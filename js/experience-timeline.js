import { mediaQueries } from "./media-queries.js";

const EDGE_THRESHOLD_PX = 2;
const EDGE_FADE_RAMP_PX = 48;
const LOGO_SAMPLE_STRIDE = 10;
const MIN_VISIBLE_ALPHA = 20;
const LIGHT_LUMINANCE_THRESHOLD = 200;

/**
 * Gives mostly-white logos a dark tile so they stay legible on the light page.
 * Only runs for entries that specify neither `logo_bg` nor `logo_theme`.
 */
function applyAdaptiveLogoBackground(logoImage) {
    if (logoImage.naturalWidth === 0) return;

    try {
        const canvas = document.createElement("canvas");
        canvas.width = logoImage.naturalWidth;
        canvas.height = logoImage.naturalHeight;

        const context = canvas.getContext("2d");
        context.drawImage(logoImage, 0, 0);

        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let luminanceSum = 0;
        let sampleCount = 0;

        for (let offset = 0; offset < data.length; offset += LOGO_SAMPLE_STRIDE * 4) {
            if (data[offset + 3] <= MIN_VISIBLE_ALPHA) continue;

            luminanceSum += 0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2];
            sampleCount++;
        }

        if (sampleCount > 0 && luminanceSum / sampleCount > LIGHT_LUMINANCE_THRESHOLD) {
            logoImage.parentElement.style.backgroundColor = "#1d1d1f";
        }
    } catch (error) {
        console.warn("Could not inspect logo luminance for tile contrast:", error);
    }
}

/**
 * Positions the experience timeline on the newest role, toggles edge fades and prev/next
 * controls when the track overflows, and applies contrast backing to light logos.
 */
export function initExperienceTimeline() {
    const shell = document.getElementById("timeline-shell");
    const scroller = shell?.querySelector(".timeline-container");
    const track = document.getElementById("timeline");

    if (!shell || !scroller || !track) return;

    const controls = document.getElementById("timeline-controls");
    const previousButton = controls?.querySelector('[data-scroll="-1"]');
    const nextButton = controls?.querySelector('[data-scroll="1"]');

    function updateScrollIndicators() {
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

        // Use aria-disabled instead of disabled so keyboard focus is preserved at track ends.
        previousButton.setAttribute("aria-disabled", String(!canScrollLeft));
        nextButton.setAttribute("aria-disabled", String(!canScrollRight));
    }

    function scrollToNewestRole() {
        scroller.scrollLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
        updateScrollIndicators();
    }

    scroller.addEventListener("scroll", updateScrollIndicators, { passive: true });

    const resizeObserver = new ResizeObserver(updateScrollIndicators);
    resizeObserver.observe(scroller);
    resizeObserver.observe(track);

    controls?.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-scroll]");
        if (!button || button.getAttribute("aria-disabled") === "true") return;

        const firstCard = track.firstElementChild;
        const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
        const singleCardWidth = firstCard ? firstCard.getBoundingClientRect().width + gap : 0;
        const scrollDistance = Math.max(scroller.clientWidth * 0.8, singleCardWidth);

        scroller.scrollBy({
            left: Number(button.dataset.scroll) * scrollDistance,
            behavior: mediaQueries.reducedMotion.matches ? "auto" : "smooth"
        });
    });

    for (const logo of track.querySelectorAll("img[data-auto-background]")) {
        if (logo.complete) {
            applyAdaptiveLogoBackground(logo);
        } else {
            logo.addEventListener("load", () => applyAdaptiveLogoBackground(logo), { once: true });
        }
    }

    // Wait until fonts and layout settle before revealing the track at the rightmost role.
    scrollToNewestRole();

    const pageLoaded = document.readyState === "complete"
        ? Promise.resolve()
        : new Promise((resolve) => window.addEventListener("load", resolve, { once: true }));
    const fontsReady = document.fonts?.ready ?? Promise.resolve();

    Promise.all([pageLoaded, fontsReady]).then(() => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                scrollToNewestRole();
                shell.classList.remove("is-loading");
            });
        });
    });
}
