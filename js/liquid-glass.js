import { mediaQueries, onMediaChange } from "./media-queries.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const GLASS_REFRACTIVE_INDEX = 1.5;
const PROFILE_SAMPLES = 128;
const MAX_CACHE_ENTRIES = 16;
const WIDTH_MORPH_DURATION_MS = 650;
// -60 deg directional rim highlights opposing top-left and bottom-right bevel arcs.
const SPECULAR_LIGHT_ANGLE = -Math.PI / 3;
const SPECULAR_LIGHT_X = Math.cos(SPECULAR_LIGHT_ANGLE);
const SPECULAR_LIGHT_Y = Math.sin(SPECULAR_LIGHT_ANGLE);

const GLASS_TARGETS = [
    {
        elementId: "nav-current",
        filterId: "lg-nav-current",
        bezelRatio: 0.78,
        thickness: 86,
        blur: 2.0,
        scaleRatio: 0.88,
        specularOpacity: 0.44,
        specularSaturation: 6
    },
    {
        elementId: "nav-list",
        filterId: "lg-nav-list",
        bezelRatio: 0.8,
        thickness: 58,
        blur: 5.5,
        scaleRatio: 0.7,
        specularOpacity: 0.36,
        specularSaturation: 4
    },
    {
        elementId: "search-field",
        filterId: "lg-search-field",
        bezelRatio: 0.78,
        thickness: 88,
        blur: 3.0,
        scaleRatio: 0.88,
        specularOpacity: 0.44,
        specularSaturation: 6
    }
];

function evaluateSquircle(x) {
    const clamped = Math.max(0, Math.min(1, x));
    return Math.pow(Math.max(0, 1 - Math.pow(1 - clamped, 4)), 0.25);
}

function refractThroughSurface(normalX, normalY, eta) {
    const discriminant = 1 - eta * eta * (1 - normalY * normalY);
    if (discriminant < 0) return null;

    const factor = eta * normalY + Math.sqrt(discriminant);
    return [-factor * normalX, eta - factor * normalY];
}

/**
 * Computes the 1D radial refraction displacement profile along a convex squircle bevel
 * using Snell's law from air (n = 1.0) into glass (n = 1.5).
 */
function computeRefractionProfile(glassThickness, bezelWidth) {
    const eta = 1 / GLASS_REFRACTIVE_INDEX;
    const displacements = new Float32Array(PROFILE_SAMPLES);
    let maxDisplacement = 0;

    for (let i = 0; i < PROFILE_SAMPLES; i++) {
        const x = i / PROFILE_SAMPLES;
        const y = evaluateSquircle(x);
        const step = x < 1 ? 0.0001 : -0.0001;
        const slope = (evaluateSquircle(x + step) - y) / step;
        const normalLength = Math.hypot(slope, 1);

        const ray = refractThroughSurface(-slope / normalLength, -1 / normalLength, eta);
        if (ray && Math.abs(ray[1]) > 0.0001) {
            const depth = y * bezelWidth + glassThickness;
            const displacement = ray[0] * (depth / ray[1]);
            displacements[i] = displacement;
            maxDisplacement = Math.max(maxDisplacement, Math.abs(displacement));
        }
    }

    return { displacements, maxDisplacement };
}

function renderGlassSlice(sliceWidth, sliceHeight, metrics, profile, getHorizontalOffset) {
    const {
        ratio,
        radiusPx,
        bezelPx,
        radiusSq,
        outerAntialiasSq,
        innerBezelSq,
        middleSpanHeight,
        rimWidthPx
    } = metrics;
    const { displacements, maxDisplacement } = profile;
    const sampleCount = displacements.length;

    const displacementCanvas = document.createElement("canvas");
    displacementCanvas.width = sliceWidth;
    displacementCanvas.height = sliceHeight;
    const displacementContext = displacementCanvas.getContext("2d");
    const displacementImage = displacementContext.createImageData(sliceWidth, sliceHeight);
    const displacementPixels = displacementImage.data;

    // Fill flat interior with neutral displacement (R=128, G=128, B=0, A=255).
    for (let offset = 0; offset < displacementPixels.length; offset += 4) {
        displacementPixels[offset] = 128;
        displacementPixels[offset + 1] = 128;
        displacementPixels[offset + 3] = 255;
    }

    const specularCanvas = document.createElement("canvas");
    specularCanvas.width = sliceWidth;
    specularCanvas.height = sliceHeight;
    const specularContext = specularCanvas.getContext("2d");
    const specularImage = specularContext.createImageData(sliceWidth, sliceHeight);
    const specularPixels = specularImage.data;

    for (let y = 0; y < sliceHeight; y++) {
        const offsetY = y < radiusPx
            ? y - radiusPx
            : y >= sliceHeight - radiusPx
                ? y - radiusPx - middleSpanHeight
                : 0;

        for (let x = 0; x < sliceWidth; x++) {
            const offsetX = getHorizontalOffset(x);
            const distanceSq = offsetX * offsetX + offsetY * offsetY;
            if (distanceSq > outerAntialiasSq || distanceSq < innerBezelSq) continue;

            const distance = Math.sqrt(distanceSq);
            if (distance < 0.0001) continue;

            const pixelIndex = (y * sliceWidth + x) * 4;
            const distanceFromEdge = radiusPx - distance;
            const edgeAlpha = distanceSq < radiusSq
                ? 1
                : Math.max(0, 1 - (distance - radiusPx) / ratio);
            const dirX = offsetX / distance;
            const dirY = offsetY / distance;

            if (distanceFromEdge >= 0 && maxDisplacement > 0) {
                const sampleIndex = Math.min(
                    sampleCount - 1,
                    Math.floor((distanceFromEdge / bezelPx) * sampleCount)
                );
                const normalizedDisplacement = displacements[sampleIndex] / maxDisplacement;
                displacementPixels[pixelIndex] = Math.round(128 - dirX * normalizedDisplacement * 127 * edgeAlpha);
                displacementPixels[pixelIndex + 1] = Math.round(128 - dirY * normalizedDisplacement * 127 * edgeAlpha);
                displacementPixels[pixelIndex + 2] = 0;
                displacementPixels[pixelIndex + 3] = 255;
            }

            // Hairline specular rim matching the 1 CSS px edge bevel.
            const rimProfile = 1 - (1 - distanceFromEdge / rimWidthPx) ** 2;
            if (rimProfile > 0) {
                const alignment = Math.abs(dirX * SPECULAR_LIGHT_X - dirY * SPECULAR_LIGHT_Y);
                const intensity = alignment * Math.sqrt(rimProfile);
                const channel = Math.round(255 * intensity);
                const alpha = Math.round(255 * intensity * intensity * edgeAlpha);

                specularPixels[pixelIndex] = channel;
                specularPixels[pixelIndex + 1] = channel;
                specularPixels[pixelIndex + 2] = channel;
                specularPixels[pixelIndex + 3] = alpha;
            }
        }
    }

    displacementContext.putImageData(displacementImage, 0, 0);
    specularContext.putImageData(specularImage, 0, 0);

    return {
        displacementUrl: displacementCanvas.toDataURL("image/png"),
        specularUrl: specularCanvas.toDataURL("image/png")
    };
}

/**
 * Builds 3-slice displacement and specular PNG maps (left cap, 1px repeatable center band,
 * right cap). Because a rounded rectangle is invariant horizontally between its caps, any
 * width >= 2R composes cleanly by updating SVG feImage coordinates with zero canvas redraws.
 */
function buildThreeSliceAssets(cssHeight, cssRadius, bezelWidth, profile) {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const sliceHeight = Math.max(8, Math.round(cssHeight * ratio));
    const clampedRadius = Math.max(2, Math.min(cssRadius, cssHeight / 2));
    const effectiveBezel = Math.max(3, Math.min(bezelWidth, clampedRadius - 1));

    const capCssWidth = Math.max(2, Math.ceil(clampedRadius));
    const capWidth = Math.max(2, Math.round(capCssWidth * ratio));
    const radiusPx = clampedRadius * ratio;
    const bezelPx = effectiveBezel * ratio;

    const metrics = {
        ratio,
        radiusPx,
        bezelPx,
        radiusSq: radiusPx * radiusPx,
        outerAntialiasSq: (radiusPx + ratio) ** 2,
        innerBezelSq: Math.max(0, radiusPx - bezelPx) ** 2,
        middleSpanHeight: sliceHeight - radiusPx * 2,
        rimWidthPx: ratio
    };

    const left = renderGlassSlice(capWidth, sliceHeight, metrics, profile, (x) => (x < radiusPx ? x - radiusPx : 0));
    const middle = renderGlassSlice(1, sliceHeight, metrics, profile, () => 0);
    const right = renderGlassSlice(
        capWidth,
        sliceHeight,
        metrics,
        profile,
        (x) => (x >= capWidth - radiusPx ? x - (capWidth - radiusPx) : 0)
    );

    return {
        capCssWidth,
        displacement: {
            left: left.displacementUrl,
            middle: middle.displacementUrl,
            right: right.displacementUrl
        },
        specular: {
            left: left.specularUrl,
            middle: middle.specularUrl,
            right: right.specularUrl
        }
    };
}

function createSvgElement(tagName, attributes) {
    const element = document.createElementNS(SVG_NS, tagName);
    for (const [name, value] of Object.entries(attributes)) {
        element.setAttribute(name, String(value));
    }
    return element;
}

function createThreeSliceNodes(prefix, resultName) {
    const baseAttributes = {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        preserveAspectRatio: "none"
    };

    const middle = createSvgElement("feImage", { ...baseAttributes, result: `${prefix}_mid` });
    const left = createSvgElement("feImage", { ...baseAttributes, result: `${prefix}_left` });
    const right = createSvgElement("feImage", { ...baseAttributes, result: `${prefix}_right` });

    const merge = createSvgElement("feMerge", { result: resultName });
    merge.append(
        createSvgElement("feMergeNode", { in: `${prefix}_mid` }),
        createSvgElement("feMergeNode", { in: `${prefix}_left` }),
        createSvgElement("feMergeNode", { in: `${prefix}_right` })
    );

    return { left, middle, right, merge };
}

function createGlassFilter(defs, target) {
    const filter = createSvgElement("filter", {
        id: target.filterId,
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        filterUnits: "userSpaceOnUse",
        primitiveUnits: "userSpaceOnUse",
        "color-interpolation-filters": "sRGB"
    });

    const blurNode = createSvgElement("feGaussianBlur", {
        in: "SourceGraphic",
        stdDeviation: target.blur,
        edgeMode: "duplicate",
        result: "blurred_source"
    });
    const displacementSlices = createThreeSliceNodes("disp", "displacement_map");
    const displacementNode = createSvgElement("feDisplacementMap", {
        in: "blurred_source",
        in2: "displacement_map",
        scale: 0,
        xChannelSelector: "R",
        yChannelSelector: "G",
        result: "displaced"
    });
    const saturationNode = createSvgElement("feColorMatrix", {
        in: "displaced",
        type: "saturate",
        values: target.specularSaturation,
        result: "displaced_saturated"
    });
    const specularSlices = createThreeSliceNodes("spec", "specular_layer");
    const chromaticRim = createSvgElement("feComposite", {
        in: "displaced_saturated",
        in2: "specular_layer",
        operator: "in",
        result: "specular_saturated"
    });
    const rimOpacity = createSvgElement("feComponentTransfer", {
        in: "specular_layer",
        result: "specular_faded"
    });
    rimOpacity.append(createSvgElement("feFuncA", {
        type: "linear",
        slope: target.specularOpacity
    }));
    const compositeChromatic = createSvgElement("feBlend", {
        in: "specular_saturated",
        in2: "displaced",
        mode: "normal",
        result: "with_saturation"
    });
    const compositeHighlight = createSvgElement("feBlend", {
        in: "specular_faded",
        in2: "with_saturation",
        mode: "normal"
    });

    filter.append(
        blurNode,
        displacementSlices.middle,
        displacementSlices.left,
        displacementSlices.right,
        displacementSlices.merge,
        displacementNode,
        saturationNode,
        specularSlices.middle,
        specularSlices.left,
        specularSlices.right,
        specularSlices.merge,
        chromaticRim,
        rimOpacity,
        compositeChromatic,
        compositeHighlight
    );
    defs.append(filter);

    return {
        target,
        filter,
        displacementNode,
        displacementSlices,
        specularSlices,
        sliceKey: "",
        width: 0,
        capCssWidth: 0,
        morphFrameId: 0
    };
}

function createLruCache(maxEntries) {
    const entries = new Map();

    return {
        getOrCreate(key, createValue) {
            if (entries.has(key)) {
                const value = entries.get(key);
                entries.delete(key);
                entries.set(key, value);
                return value;
            }

            const value = createValue();
            entries.set(key, value);

            if (entries.size > maxEntries) {
                const oldestKey = entries.keys().next().value;
                entries.delete(oldestKey);
            }

            return value;
        }
    };
}

function updateFilterWidth(instance, rawWidth) {
    if (rawWidth < 8 || !instance.capCssWidth) return;

    const width = Math.round(rawWidth);
    if (width === instance.width) return;
    instance.width = width;

    const cap = Math.min(instance.capCssWidth, Math.floor(width / 2));
    const middleWidth = Math.max(0, width - cap * 2);
    const rightX = width - cap;

    instance.filter.setAttribute("width", String(width));

    // Tuck the opaque displacement band 0.5px behind the caps to avoid subpixel seams.
    instance.displacementSlices.left.setAttribute("width", String(cap));
    instance.displacementSlices.middle.setAttribute("x", String(Math.max(0, cap - 0.5)));
    instance.displacementSlices.middle.setAttribute("width", String(middleWidth + 1));
    instance.displacementSlices.right.setAttribute("x", String(rightX));
    instance.displacementSlices.right.setAttribute("width", String(cap));

    // Keep translucent specular slices flush so edge alpha never doubles.
    instance.specularSlices.left.setAttribute("width", String(cap));
    instance.specularSlices.middle.setAttribute("x", String(cap));
    instance.specularSlices.middle.setAttribute("width", String(middleWidth));
    instance.specularSlices.right.setAttribute("x", String(rightX));
    instance.specularSlices.right.setAttribute("width", String(cap));
}

/**
 * Progressively enhances floating controls (navigation pill, menu, and sticky search bar)
 * with Snell's-law SVG backdrop refraction in Chromium. Other engines keep the frosted CSS
 * backdrop-filter fallback.
 */
export function initLiquidGlass() {
    const isChromium = Boolean(window.chrome) && !/Firefox/i.test(navigator.userAgent);
    if (!isChromium) return;

    const resolvedTargets = GLASS_TARGETS
        .map((config) => ({ ...config, element: document.getElementById(config.elementId) }))
        .filter((config) => config.element !== null);

    if (resolvedTargets.length === 0) return;

    const svg = createSvgElement("svg", { id: "liquid-glass-defs", "aria-hidden": "true" });
    svg.style.cssText = "position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;";
    const defs = createSvgElement("defs", {});
    svg.append(defs);
    document.body.append(svg);

    const instancesByElement = new Map();
    const instances = resolvedTargets.map((target) => {
        const instance = createGlassFilter(defs, target);
        instancesByElement.set(target.element, instance);
        return instance;
    });

    const sliceCache = createLruCache(MAX_CACHE_ENTRIES);
    const pendingSync = new Set();
    let syncFrameId = 0;

    function disableAll() {
        for (const instance of instances) {
            if (instance.morphFrameId) {
                cancelAnimationFrame(instance.morphFrameId);
                instance.morphFrameId = 0;
            }
            const { element } = instance.target;
            element.classList.remove("has-liquid-glass");
            element.style.removeProperty("backdrop-filter");
            element.style.removeProperty("-webkit-backdrop-filter");
        }
    }

    function syncInstance(instance) {
        if (mediaQueries.reducedTransparency.matches) return;

        const { element, filterId, bezelRatio, thickness, scaleRatio } = instance.target;
        // Measure unscaled layout size so transform springs do not trigger slice rebuilds.
        const width = Math.round(element.offsetWidth);
        const height = Math.round(element.offsetHeight);
        if (width < 8 || height < 8) return;

        const computedRadius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
        const radius = Math.round(Math.min(computedRadius, width / 2, height / 2));
        const bezel = Math.max(8, Math.min(radius - 1, Math.round(radius * bezelRatio)));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const sliceKey = `h${height}r${radius}b${bezel}t${thickness}d${dpr}`;

        if (sliceKey !== instance.sliceKey) {
            instance.sliceKey = sliceKey;
            instance.width = 0;

            const { maxDisplacement, assets } = sliceCache.getOrCreate(sliceKey, () => {
                const profile = computeRefractionProfile(thickness, bezel);
                return {
                    maxDisplacement: profile.maxDisplacement,
                    assets: buildThreeSliceAssets(height, radius, bezel, profile)
                };
            });

            instance.capCssWidth = assets.capCssWidth;
            instance.filter.setAttribute("height", String(height));
            instance.displacementNode.setAttribute(
                "scale",
                String(Math.round(maxDisplacement * scaleRatio * 10) / 10)
            );

            const sliceNodes = [
                instance.displacementSlices.left,
                instance.displacementSlices.middle,
                instance.displacementSlices.right,
                instance.specularSlices.left,
                instance.specularSlices.middle,
                instance.specularSlices.right
            ];
            for (const node of sliceNodes) {
                node.setAttribute("height", String(height));
            }

            instance.displacementSlices.left.setAttribute("href", assets.displacement.left);
            instance.displacementSlices.middle.setAttribute("href", assets.displacement.middle);
            instance.displacementSlices.right.setAttribute("href", assets.displacement.right);
            instance.specularSlices.left.setAttribute("href", assets.specular.left);
            instance.specularSlices.middle.setAttribute("href", assets.specular.middle);
            instance.specularSlices.right.setAttribute("href", assets.specular.right);
        }

        updateFilterWidth(instance, width);
        element.classList.add("has-liquid-glass");
        element.style.backdropFilter = `url(#${filterId})`;
        element.style.webkitBackdropFilter = `url(#${filterId})`;
    }

    function trackWidthTransition(instance) {
        if (mediaQueries.reducedTransparency.matches || !instance.sliceKey) return;
        if (instance.morphFrameId) cancelAnimationFrame(instance.morphFrameId);

        const startedAt = performance.now();
        function step(now) {
            instance.morphFrameId = 0;
            if (mediaQueries.reducedTransparency.matches) return;

            updateFilterWidth(instance, instance.target.element.offsetWidth);
            if (now - startedAt < WIDTH_MORPH_DURATION_MS) {
                instance.morphFrameId = requestAnimationFrame(step);
            }
        }
        instance.morphFrameId = requestAnimationFrame(step);
    }

    function finishWidthTransition(instance) {
        if (instance.morphFrameId) {
            cancelAnimationFrame(instance.morphFrameId);
            instance.morphFrameId = 0;
        }
        syncInstance(instance);
    }

    function flushPendingSync() {
        syncFrameId = 0;
        for (const instance of pendingSync) syncInstance(instance);
        pendingSync.clear();
    }

    function scheduleSync(instance) {
        if (mediaQueries.reducedTransparency.matches) return;
        pendingSync.add(instance);
        if (syncFrameId) return;
        syncFrameId = requestAnimationFrame(flushPendingSync);
    }

    const resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
            const instance = instancesByElement.get(entry.target);
            if (instance) scheduleSync(instance);
        }
    });

    for (const instance of instances) {
        const { element } = instance.target;
        resizeObserver.observe(element);

        element.addEventListener("transitionrun", (event) => {
            if (event.target === element && event.propertyName === "width") {
                trackWidthTransition(instance);
            }
        });
        element.addEventListener("transitionend", (event) => {
            if (event.target === element && event.propertyName === "width") {
                finishWidthTransition(instance);
            }
        });
        element.addEventListener("transitioncancel", (event) => {
            if (event.target === element && event.propertyName === "width") {
                finishWidthTransition(instance);
            }
        });
    }

    function syncAll() {
        if (mediaQueries.reducedTransparency.matches) {
            disableAll();
            return;
        }
        for (const instance of instances) scheduleSync(instance);
    }

    syncAll();
    (document.fonts?.ready ?? Promise.resolve()).then(syncAll);
    onMediaChange(mediaQueries.reducedTransparency, syncAll);
}
