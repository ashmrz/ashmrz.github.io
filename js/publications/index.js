import { initMediaLightbox } from "./lightbox.js";
import { initPublicationSearch } from "./search.js";
import { initLazyVideos } from "./video.js";

function initAbstractToggles(container) {
    container.addEventListener("click", (event) => {
        if (event.target.closest("a, video[controls], [data-lightbox-trigger]")) return;
        if (window.getSelection()?.toString().trim()) return;

        const card = event.target.closest(".publication-card.is-expandable");
        if (!card) return;

        const isExpanded = card.classList.toggle("is-expanded");
        card.querySelector(".abstract-toggle")?.setAttribute("aria-expanded", String(isExpanded));
    });
}

/** Wires abstract toggles, lazy video playback, the media lightbox, and publication search. */
export function initPublications({ closeNavMenu }) {
    const container = document.getElementById("publications-container");
    if (!container) return;

    initAbstractToggles(container);
    initLazyVideos(container);
    initMediaLightbox(container);
    initPublicationSearch(container, { closeNavMenu });
}
