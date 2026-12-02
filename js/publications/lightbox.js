import { mediaQueries } from "../media-queries.js";
import { attachVideoSources } from "./video.js";

const SWIPE_THRESHOLD_PX = 48;
const VIEW_TRANSITION_NAME = "lightbox-hero";

function canUseViewTransition() {
    return typeof document.startViewTransition === "function" && !mediaQueries.reducedMotion.matches;
}

function isElementInViewport(element) {
    const rect = element.getBoundingClientRect();
    return (
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom > 0 &&
        rect.top < window.innerHeight &&
        rect.right > 0 &&
        rect.left < window.innerWidth
    );
}

/**
 * Native `<dialog>` lightbox for full-resolution publication video and figure previews,
 * with shared-element View Transitions, previous/next reel navigation, keyboard arrows,
 * and touch swipe support.
 */
export function initMediaLightbox(container) {
    const dialog = document.getElementById("media-lightbox");
    const stage = document.getElementById("lightbox-stage");
    const closeButton = document.getElementById("lightbox-close");
    const previousButton = document.getElementById("lightbox-prev");
    const nextButton = document.getElementById("lightbox-next");
    const venueContainer = document.getElementById("lightbox-venue");
    const counterLabel = document.getElementById("lightbox-counter");
    const titleHeading = document.getElementById("lightbox-title");
    const linksContainer = document.getElementById("lightbox-links");

    if (!dialog || !stage || typeof dialog.showModal !== "function") return;

    let visibleTriggers = [];
    let currentIndex = -1;
    let activeTrigger = null;
    let pausedInlineVideo = null;
    let transitioningTrigger = null;
    let touchStartX = 0;
    let touchStartY = 0;

    function clearTransitionNames() {
        stage.style.viewTransitionName = "";
        if (transitioningTrigger) {
            transitioningTrigger.style.viewTransitionName = "";
            transitioningTrigger = null;
        }
    }

    function getVisibleTriggers() {
        return Array.from(container.querySelectorAll("[data-lightbox-trigger]"))
            .filter((trigger) => !trigger.closest("[hidden]"));
    }

    function releaseStageVideo() {
        const modalVideo = stage.querySelector("video");
        if (modalVideo) {
            modalVideo.pause();
            modalVideo.replaceChildren();
            modalVideo.load();
        }
    }

    function resumePausedInlineVideo() {
        if (
            pausedInlineVideo &&
            !document.hidden &&
            !mediaQueries.reducedMotion.matches &&
            !pausedInlineVideo.closest("[hidden]")
        ) {
            pausedInlineVideo.play().catch(() => {});
        }
        pausedInlineVideo = null;
    }

    function buildLightboxVideo(inlineVideo) {
        const modalVideo = document.createElement("video");
        modalVideo.className = "lightbox-video";
        modalVideo.controls = true;
        modalVideo.playsInline = true;
        modalVideo.loop = true;
        modalVideo.muted = true;
        modalVideo.preload = "auto";
        modalVideo.setAttribute("aria-label", inlineVideo.getAttribute("aria-label") || "Publication video preview");

        // Reserve exact aspect ratio immediately so View Transition snapshots never jump height.
        if (inlineVideo.videoWidth > 0 && inlineVideo.videoHeight > 0) {
            modalVideo.style.aspectRatio = `${inlineVideo.videoWidth} / ${inlineVideo.videoHeight}`;
        } else {
            modalVideo.style.aspectRatio = "16 / 9";
        }

        const poster = inlineVideo.poster || inlineVideo.dataset.poster;
        if (poster) modalVideo.poster = poster;

        attachVideoSources(modalVideo, inlineVideo.dataset.src, inlineVideo.dataset.srcAv1);

        const resumeTime = Number.isFinite(inlineVideo.currentTime) ? inlineVideo.currentTime : 0;
        if (!inlineVideo.paused) {
            inlineVideo.pause();
            pausedInlineVideo = inlineVideo;
        }

        modalVideo.addEventListener("loadedmetadata", () => {
            if (modalVideo.videoWidth > 0 && modalVideo.videoHeight > 0) {
                modalVideo.style.aspectRatio = `${modalVideo.videoWidth} / ${modalVideo.videoHeight}`;
            }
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

    function updateNavigationControls() {
        const count = visibleTriggers.length;
        const hasMultiple = count > 1;

        if (previousButton) previousButton.hidden = !hasMultiple;
        if (nextButton) nextButton.hidden = !hasMultiple;

        if (counterLabel) {
            counterLabel.hidden = !hasMultiple;
            counterLabel.textContent = hasMultiple ? `${currentIndex + 1} / ${count}` : "";
        }
    }

    function renderTrigger(trigger) {
        const card = trigger.closest(".publication-card");
        if (!card) return false;

        const inlineVideo = trigger.querySelector("video");
        const inlineImage = trigger.querySelector("img");
        if (!inlineVideo && !inlineImage) return false;

        releaseStageVideo();
        resumePausedInlineVideo();

        activeTrigger = trigger;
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

        if (venueContainer) {
            venueContainer.replaceChildren();
            const sourceVenue = card.querySelector(".publication-venue");
            if (sourceVenue) {
                for (const child of sourceVenue.children) {
                    venueContainer.append(child.cloneNode(true));
                }
            }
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

        updateNavigationControls();
        return true;
    }

    function openLightbox(trigger) {
        visibleTriggers = getVisibleTriggers();
        currentIndex = visibleTriggers.indexOf(trigger);
        if (currentIndex === -1) return;

        if (!canUseViewTransition() || dialog.open || !isElementInViewport(trigger)) {
            if (!renderTrigger(trigger)) return;
            if (!dialog.open) dialog.showModal();
            return;
        }

        clearTransitionNames();
        transitioningTrigger = trigger;
        trigger.style.viewTransitionName = VIEW_TRANSITION_NAME;
        dialog.classList.add("is-view-transitioning");

        const transition = document.startViewTransition(() => {
            trigger.style.viewTransitionName = "";
            if (!renderTrigger(trigger)) return;
            stage.style.viewTransitionName = VIEW_TRANSITION_NAME;
            if (!dialog.open) dialog.showModal();
        });

        transition.finished.finally(() => {
            clearTransitionNames();
            dialog.classList.remove("is-view-transitioning");
        }).catch(() => {});
    }

    function closeLightbox() {
        if (!dialog.open) return;

        const targetTrigger = activeTrigger && isElementInViewport(activeTrigger) ? activeTrigger : null;
        if (!canUseViewTransition() || !targetTrigger) {
            dialog.close();
            return;
        }

        clearTransitionNames();
        transitioningTrigger = targetTrigger;
        stage.style.viewTransitionName = VIEW_TRANSITION_NAME;
        dialog.classList.add("is-view-transitioning");

        const transition = document.startViewTransition(() => {
            stage.style.viewTransitionName = "";
            targetTrigger.style.viewTransitionName = VIEW_TRANSITION_NAME;
            dialog.close();
        });

        transition.finished.finally(() => {
            clearTransitionNames();
            dialog.classList.remove("is-view-transitioning");
        }).catch(() => {});
    }

    function stepLightbox(direction) {
        if (visibleTriggers.length <= 1) return;
        currentIndex = (currentIndex + direction + visibleTriggers.length) % visibleTriggers.length;
        renderTrigger(visibleTriggers[currentIndex]);
    }

    function handleClose() {
        releaseStageVideo();
        stage.replaceChildren();
        stage.classList.remove("lightbox-stage--video");
        resumePausedInlineVideo();

        if (activeTrigger) {
            const focusTarget = activeTrigger.querySelector(".media-expand-trigger") || activeTrigger;
            focusTarget.focus({ preventScroll: true });
            activeTrigger = null;
        }
        visibleTriggers = [];
        currentIndex = -1;
    }

    container.addEventListener("click", (event) => {
        if (event.target.closest("video[controls]") && !event.target.closest(".media-expand-trigger")) return;
        const trigger = event.target.closest("[data-lightbox-trigger]");
        if (trigger) openLightbox(trigger);
    });

    previousButton?.addEventListener("click", () => stepLightbox(-1));
    nextButton?.addEventListener("click", () => stepLightbox(1));
    closeButton?.addEventListener("click", closeLightbox);

    dialog.addEventListener("click", (event) => {
        if (event.target === dialog) closeLightbox();
    });

    dialog.addEventListener("cancel", (event) => {
        if (!canUseViewTransition() || !activeTrigger || !isElementInViewport(activeTrigger)) return;
        event.preventDefault();
        closeLightbox();
    });

    dialog.addEventListener("keydown", (event) => {
        // Leave left/right arrows alone when focused inside the video element so native seeking works.
        if (document.activeElement?.tagName === "VIDEO") return;
        if (event.key === "ArrowLeft") {
            event.preventDefault();
            stepLightbox(-1);
        } else if (event.key === "ArrowRight") {
            event.preventDefault();
            stepLightbox(1);
        }
    });

    stage.addEventListener("touchstart", (event) => {
        const touch = event.changedTouches[0];
        if (!touch) return;
        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
    }, { passive: true });

    stage.addEventListener("touchend", (event) => {
        const touch = event.changedTouches[0];
        if (!touch) return;

        const deltaX = touch.clientX - touchStartX;
        const deltaY = touch.clientY - touchStartY;
        if (Math.abs(deltaX) >= SWIPE_THRESHOLD_PX && Math.abs(deltaX) > Math.abs(deltaY) * 1.4) {
            stepLightbox(deltaX < 0 ? 1 : -1);
        }
    }, { passive: true });

    dialog.addEventListener("close", handleClose);
}
