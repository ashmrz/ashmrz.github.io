import { mediaQueries } from "../media-queries.js";
import { attachVideoSources } from "./video.js";

/**
 * Native `<dialog>` lightbox for full-resolution publication video and figure previews.
 */
export function initMediaLightbox(container) {
    const dialog = document.getElementById("media-lightbox");
    const stage = document.getElementById("lightbox-stage");
    const closeButton = document.getElementById("lightbox-close");
    const venueLabel = document.getElementById("lightbox-venue");
    const titleHeading = document.getElementById("lightbox-title");
    const linksContainer = document.getElementById("lightbox-links");

    if (!dialog || !stage || typeof dialog.showModal !== "function") return;

    let activeTrigger = null;
    let pausedInlineVideo = null;

    function buildLightboxVideo(inlineVideo) {
        const modalVideo = document.createElement("video");
        modalVideo.className = "lightbox-video";
        modalVideo.controls = true;
        modalVideo.playsInline = true;
        modalVideo.loop = true;
        modalVideo.muted = true;
        modalVideo.preload = "auto";
        modalVideo.setAttribute("aria-label", inlineVideo.getAttribute("aria-label") || "Publication video preview");

        const poster = inlineVideo.poster || inlineVideo.dataset.poster;
        if (poster) modalVideo.poster = poster;

        attachVideoSources(modalVideo, inlineVideo.dataset.src, inlineVideo.dataset.srcAv1);

        const resumeTime = Number.isFinite(inlineVideo.currentTime) ? inlineVideo.currentTime : 0;
        if (!inlineVideo.paused) {
            inlineVideo.pause();
            pausedInlineVideo = inlineVideo;
        }

        modalVideo.addEventListener("loadedmetadata", () => {
            if (resumeTime > 0 && resumeTime < (modalVideo.duration || Infinity)) {
                try {
                    modalVideo.currentTime = resumeTime;
                } catch {
                    // Ignore seek errors if the browser has not buffered that range yet.
                }
            }
        }, { once: true });

        return modalVideo;
    }

    function openLightbox(trigger) {
        const card = trigger.closest(".publication-card");
        if (!card) return;

        const inlineVideo = trigger.querySelector("video");
        const inlineImage = trigger.querySelector("img");
        if (!inlineVideo && !inlineImage) return;

        activeTrigger = trigger;
        pausedInlineVideo = null;
        stage.replaceChildren();
        stage.classList.toggle("lightbox-stage--video", Boolean(inlineVideo));

        const frame = document.createElement("div");
        frame.className = "lightbox-media-frame";

        if (inlineVideo) {
            const modalVideo = buildLightboxVideo(inlineVideo);
            frame.append(modalVideo);
            stage.append(frame);
            modalVideo.load();
            if (!mediaQueries.reducedMotion.matches) {
                modalVideo.play().catch(() => {});
            }
        } else {
            const modalImage = document.createElement("img");
            modalImage.className = "lightbox-image";
            modalImage.src = inlineImage.currentSrc || inlineImage.src;
            modalImage.alt = inlineImage.alt;
            frame.append(modalImage);
            stage.append(frame);
        }

        const quadrantLabels = trigger.querySelector(".media-composite-label-grid");
        if (quadrantLabels) {
            frame.append(quadrantLabels.cloneNode(true));
        }

        if (venueLabel) {
            venueLabel.textContent = card.querySelector(".venue-badge")?.textContent.trim() || "";
        }
        if (titleHeading) {
            titleHeading.textContent = card.querySelector(".publication-title")?.textContent.trim() || "";
        }
        if (linksContainer) {
            linksContainer.replaceChildren();
            for (const link of card.querySelectorAll(".publication-links a.project-link")) {
                linksContainer.append(link.cloneNode(true));
            }
        }

        dialog.showModal();
    }

    function handleClose() {
        const modalVideo = stage.querySelector("video");
        if (modalVideo) {
            modalVideo.pause();
            modalVideo.replaceChildren();
            modalVideo.load();
        }
        stage.replaceChildren();
        stage.classList.remove("lightbox-stage--video");

        if (
            pausedInlineVideo &&
            !document.hidden &&
            !mediaQueries.reducedMotion.matches &&
            !pausedInlineVideo.closest("[hidden]")
        ) {
            pausedInlineVideo.play().catch(() => {});
        }
        pausedInlineVideo = null;

        if (activeTrigger) {
            activeTrigger.focus({ preventScroll: true });
            activeTrigger = null;
        }
    }

    container.addEventListener("click", (event) => {
        if (event.target.closest("video[controls]")) return;
        const trigger = event.target.closest("[data-lightbox-trigger]");
        if (trigger) openLightbox(trigger);
    });

    container.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const trigger = event.target.closest("[data-lightbox-trigger]");
        if (!trigger) return;

        event.preventDefault();
        openLightbox(trigger);
    });

    closeButton?.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => {
        if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", handleClose);
}
