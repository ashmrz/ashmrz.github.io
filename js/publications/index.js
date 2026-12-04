import { mediaQueries } from "../media-queries.js";
import { initMediaLightbox } from "./lightbox.js";
import { initPublicationSearch } from "./search.js";
import { initLazyVideos } from "./video.js";

const ABSTRACT_DURATION_MS = 260;
const ABSTRACT_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

function initAbstractToggles(container) {
    const activeAnimations = new WeakMap();

    function toggleAbstract(card) {
        const drawer = card.querySelector(".abstract-content");
        const inner = drawer?.querySelector(".abstract-inner");
        const isExpanding = !card.classList.contains("is-expanded");

        if (!drawer || !inner) {
            card.classList.toggle("is-expanded", isExpanding);
            card.querySelector(".abstract-toggle")?.setAttribute("aria-expanded", String(isExpanding));
            return;
        }

        const existing = activeAnimations.get(drawer);
        let startHeight = isExpanding ? 0 : drawer.getBoundingClientRect().height;
        let startOpacity = isExpanding ? 0 : 1;

        if (existing) {
            startHeight = drawer.getBoundingClientRect().height;
            const computedOpacity = parseFloat(getComputedStyle(drawer).opacity);
            startOpacity = Number.isFinite(computedOpacity) ? computedOpacity : (isExpanding ? 0 : 1);
            existing.cancel();
            activeAnimations.delete(drawer);
        }

        card.classList.toggle("is-expanded", isExpanding);
        card.querySelector(".abstract-toggle")?.setAttribute("aria-expanded", String(isExpanding));

        if (mediaQueries.reducedMotion.matches || typeof drawer.animate !== "function") {
            drawer.style.visibility = "";
            return;
        }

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
            drawer.style.visibility = "";
            animation.cancel();
        };

        animation.oncancel = () => {
            if (activeAnimations.get(drawer) === animation) {
                activeAnimations.delete(drawer);
            }
        };
    }

    container.addEventListener("click", (event) => {
        if (event.target.closest("a, video[controls], [data-lightbox-trigger]")) return;
        if (window.getSelection()?.toString().trim()) return;

        const card = event.target.closest(".publication-card.is-expandable");
        if (!card) return;

        toggleAbstract(card);
    });

    return {
        expandAbstract(card) {
            if (card?.classList.contains("is-expandable") && !card.classList.contains("is-expanded")) {
                toggleAbstract(card);
            }
        }
    };
}

/** Wires abstract toggles, lazy video playback, the media lightbox, and publication search. */
export function initPublications({ closeNavMenu }) {
    const container = document.getElementById("publications-container");
    if (!container) return;

    const { expandAbstract } = initAbstractToggles(container);
    initLazyVideos(container);
    initMediaLightbox(container);
    initPublicationSearch(container, { closeNavMenu, expandAbstract });
}
