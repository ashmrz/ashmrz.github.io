import { mediaQueries, onMediaChange } from "../media-queries.js";

const AV1_MIME_TYPE = 'video/mp4; codecs="av01.0.05M.08"';

function isDataSaverActive() {
    const connection = navigator.connection;
    return Boolean(connection?.saveData || /^(slow-2g|2g)$/.test(connection?.effectiveType || ""));
}

/** Populates a `<video>` with AV1 first (when present) and H.264 as automatic fallback. */
export function attachVideoSources(video, h264Src, av1Src) {
    video.replaceChildren();

    if (av1Src) {
        const av1Source = document.createElement("source");
        av1Source.src = av1Src;
        av1Source.type = AV1_MIME_TYPE;
        video.append(av1Source);
    }

    if (h264Src) {
        const h264Source = document.createElement("source");
        h264Source.src = h264Src;
        h264Source.type = "video/mp4";
        video.append(h264Source);
    }
}

/**
 * Lazily loads posters and AV1/H.264 video sources as cards near the viewport,
 * crossfading each decoded video smoothly over its WebP poster. On Save-Data or 2G links,
 * keeps lightweight WebP posters on cards without auto-downloading video streams.
 */
export function initLazyVideos(container) {
    const lazyVideos = container.querySelectorAll("video.lazy-video");
    const visibleVideos = new Set();

    function shouldAutoPlay(video) {
        return !document.hidden && !mediaQueries.reducedMotion.matches && !video.closest("[hidden]");
    }

    function markVideoReady(video) {
        video.classList.add("is-ready");
    }

    function syncPlayback() {
        for (const video of visibleVideos) {
            if (shouldAutoPlay(video)) {
                video.play().catch(() => {});
            } else {
                video.pause();
            }
        }
    }

    const playbackObserver = new IntersectionObserver((entries) => {
        for (const { target: video, intersectionRatio } of entries) {
            if (intersectionRatio >= 0.15) {
                visibleVideos.add(video);
                if (shouldAutoPlay(video)) {
                    video.play().catch(() => {});
                }
            } else {
                visibleVideos.delete(video);
                video.pause();
            }
        }
    }, {
        threshold: 0.15
    });

    // Paint the WebP poster onto the container well ahead of scroll so the video fades in over it cleanly.
    const posterObserver = new IntersectionObserver((entries, observer) => {
        for (const { target: video, isIntersecting } of entries) {
            if (!isIntersecting) continue;
            const posterUrl = video.dataset.poster;
            video.poster = posterUrl;
            const mediaBox = video.closest(".publication-media, .gallery-media");
            if (mediaBox) {
                mediaBox.style.backgroundImage = `url("${posterUrl}")`;
            }
            observer.unobserve(video);
        }
    }, {
        rootMargin: "500px 300px",
        threshold: 0.01
    });

    const sourceObserver = new IntersectionObserver((entries, observer) => {
        if (isDataSaverActive()) return;

        for (const { target: video, isIntersecting } of entries) {
            if (!isIntersecting) continue;

            attachVideoSources(video, video.dataset.src, video.dataset.srcAv1);
            video.controls = mediaQueries.reducedMotion.matches;
            video.addEventListener("loadeddata", () => markVideoReady(video), { once: true });
            video.load();
            if (video.readyState >= 2) {
                markVideoReady(video);
            }
            video.classList.remove("lazy-video");
            playbackObserver.observe(video);
            observer.unobserve(video);
        }
    }, {
        rootMargin: "50px 120px",
        threshold: 0.01
    });

    function observePendingVideos() {
        if (isDataSaverActive()) return;
        for (const video of container.querySelectorAll("video.lazy-video")) {
            sourceObserver.observe(video);
        }
    }

    for (const video of lazyVideos) {
        if (video.dataset.poster) {
            posterObserver.observe(video);
        }
    }
    observePendingVideos();

    navigator.connection?.addEventListener?.("change", observePendingVideos);
    document.addEventListener("visibilitychange", syncPlayback);

    onMediaChange(mediaQueries.reducedMotion, () => {
        for (const video of container.querySelectorAll("video")) {
            if (!video.classList.contains("lazy-video")) {
                video.controls = mediaQueries.reducedMotion.matches;
            }
        }
        syncPlayback();
    });

    // Media errors do not bubble, so listen during capture and hide broken previews.
    container.addEventListener("error", (event) => {
        if (event.target.matches("img, video")) {
            event.target.hidden = true;
        }
    }, true);
}
