/*
 * Shared media queries used across feature modules so each MediaQueryList is created once.
 */
export const mediaQueries = {
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)"),
    reducedTransparency: window.matchMedia("(prefers-reduced-transparency: reduce)"),
    tablet: window.matchMedia("(max-width: 768px)"),
    phone: window.matchMedia("(max-width: 600px)"),
    touchDevice: window.matchMedia("(max-width: 600px), (pointer: coarse)")
};

/** Registers a change listener on a MediaQueryList. */
export function onMediaChange(query, listener) {
    query.addEventListener?.("change", listener);
}
