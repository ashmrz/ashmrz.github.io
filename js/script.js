/*
 * Browser behavior for the site. The page content is rendered into index.html at build time
 * (see vite.config.js and scripts/render-content.mjs); this module only adds interactivity.
 */
const SEARCH_DEBOUNCE_MS = 220;
const SVG_NS = "http://www.w3.org/2000/svg";

initBackgroundMesh();
initSectionNav();
initTimeline();
initPublications();
initLiquidGlass();
initFooterYear();

/**
 * Subtle, low-resolution WebGL mesh gradient inspired by Paper Shaders (distortion=0.8, swirl=0.1)
 * using the site's light pastel palette. Renders at <=256px and lets the GPU upscale cleanly.
 */
function initBackgroundMesh() {
    const canvas = document.getElementById("bg-mesh");
    if (!canvas) return;

    const gl = canvas.getContext("webgl", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: "low-power",
        preserveDrawingBuffer: false
    });
    if (!gl) return;

    const vertexSource = `
        attribute vec2 a_pos;
        varying vec2 v_uv;
        void main() {
            v_uv = a_pos * 0.5 + 0.5;
            gl_Position = vec4(a_pos, 0.0, 1.0);
        }
    `;

    const fragmentSource = `
        precision mediump float;
        varying vec2 v_uv;
        uniform float u_time;
        uniform vec2 u_res;

        // Ultra-subtle light palette staying faithful to the original #f7f8fb -> #eceff4 tone
        // with only gentle, airy hints of periwinkle blue, lavender, and rose mist.
        const vec3 c0 = vec3(0.969, 0.974, 0.986); // #f7f8fb pearl mist
        const vec3 c1 = vec3(0.902, 0.933, 0.984); // #e6eefb whisper sky blue
        const vec3 c2 = vec3(0.933, 0.941, 0.980); // #eef0fa whisper periwinkle
        const vec3 c3 = vec3(0.965, 0.949, 0.965); // #f6f2f6 ultra-subtle blush mist
        const vec3 c4 = vec3(0.925, 0.937, 0.957); // #eceff4 cool slate base

        mat2 rot(float a) {
            float s = sin(a);
            float c = cos(a);
            return mat2(c, -s, s, c);
        }

        void main() {
            vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
            vec2 p = (v_uv - 0.5) * aspect;
            float t = u_time * 0.16;

            // Gentle vortex swirl (swirl = 0.1)
            float r = length(p);
            p = rot(0.1 * exp(-r * 1.35) * (1.0 + 0.25 * sin(t * 0.7))) * p;

            // Organic domain warp (distortion = 0.8)
            vec2 w = p;
            w += 0.26 * vec2(
                sin(p.y * 2.1 + t * 1.15) + 0.5 * cos(p.x * 1.7 - t * 0.85),
                cos(p.x * 2.0 - t * 1.05) + 0.5 * sin(p.y * 1.8 + t * 0.9)
            );
            w += 0.14 * vec2(
                sin(w.y * 3.2 - t * 0.7),
                cos(w.x * 3.1 + t * 0.8)
            );

            // Drifting color spots along distinct Lissajous trajectories
            vec2 s0 = vec2(-0.42 + 0.24 * sin(t * 0.8), 0.34 + 0.22 * cos(t * 0.65)) * aspect;
            vec2 s1 = vec2(-0.36 + 0.28 * cos(t * 0.55 + 1.1), 0.36 + 0.22 * sin(t * 0.72)) * aspect;
            vec2 s2 = vec2(0.42 + 0.26 * sin(t * 0.62 + 2.4), 0.18 + 0.28 * cos(t * 0.58)) * aspect;
            vec2 s3 = vec2(0.28 + 0.30 * cos(t * 0.48 + 4.1), -0.34 + 0.24 * sin(t * 0.66)) * aspect;
            vec2 s4 = vec2(-0.22 + 0.24 * sin(t * 0.52 + 5.2), -0.38 + 0.22 * cos(t * 0.6)) * aspect;

            float w0 = exp(-dot(w - s0, w - s0) * 1.65);
            float w1 = exp(-dot(w - s1, w - s1) * 1.85);
            float w2 = exp(-dot(w - s2, w - s2) * 1.75);
            float w3 = 0.72 * exp(-dot(w - s3, w - s3) * 2.15);
            float w4 = exp(-dot(w - s4, w - s4) * 1.60);

            float sum = w0 + w1 + w2 + w3 + w4 + 0.001;
            vec3 col = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3 + c4 * w4) / sum;

            // Keep top slightly lighter and bottom subtly cooler, matching original vertical tone
            col = mix(col, mix(vec3(0.969, 0.973, 0.984), vec3(0.925, 0.937, 0.957), 1.0 - v_uv.y), 0.42);

            // Tiny triangular dither prevents 8-bit banding across soft pastel tones
            float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
            col += (noise - 0.5) / 255.0;

            gl_FragColor = vec4(col, 1.0);
        }
    `;

    function compile(type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            gl.deleteShader(shader);
            return null;
        }
        return shader;
    }

    const vertexShader = compile(gl.VERTEX_SHADER, vertexSource);
    const fragmentShader = compile(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vertexShader || !fragmentShader) return;

    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(program, "a_pos");
    const timeLoc = gl.getUniformLocation(program, "u_time");
    const resLoc = gl.getUniformLocation(program, "u_res");

    gl.useProgram(program);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const maxBufferDim = 256;
    const targetFrameMs = 1000 / 30;
    let elapsedSec = 0;
    let lastTimestamp = 0;
    let lastDrawTimestamp = 0;
    let rafId = 0;

    function resize() {
        const vw = Math.max(1, window.innerWidth);
        const vh = Math.max(1, window.innerHeight);
        const scale = Math.min(1, maxBufferDim / Math.max(vw, vh));
        canvas.width = Math.max(64, Math.round(vw * scale));
        canvas.height = Math.max(64, Math.round(vh * scale));
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(resLoc, canvas.width, canvas.height);
    }

    function drawFrame() {
        gl.uniform1f(timeLoc, elapsedSec);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    function tick(now) {
        rafId = 0;
        if (document.hidden || reducedMotionQuery.matches) return;

        if (lastTimestamp > 0) {
            elapsedSec += Math.min(0.1, (now - lastTimestamp) / 1000);
        }
        lastTimestamp = now;

        if (now - lastDrawTimestamp >= targetFrameMs) {
            lastDrawTimestamp = now;
            drawFrame();
        }

        rafId = requestAnimationFrame(tick);
    }

    function syncPlayback() {
        if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
        lastTimestamp = 0;
        drawFrame();
        if (!document.hidden && !reducedMotionQuery.matches) {
            rafId = requestAnimationFrame(tick);
        }
    }

    resize();
    drawFrame();
    canvas.classList.add("is-ready");
    if (!reducedMotionQuery.matches) {
        rafId = requestAnimationFrame(tick);
    }

    canvas.addEventListener("webglcontextlost", (event) => {
        event.preventDefault();
        if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
        canvas.classList.remove("is-ready");
    });

    window.addEventListener("resize", () => {
        resize();
        drawFrame();
    }, { passive: true });

    document.addEventListener("visibilitychange", syncPlayback);
    reducedMotionQuery.addEventListener?.("change", syncPlayback);
}

/**
 * Physics-based Liquid Glass (Snell's law + convex squircle SVG displacement map + kube.io
 * chromatic & directional hairline specular rim) applied progressively in Chromium to floating
 * glass controls (navbar + sticky publication search pill).
 * Safari and Firefox cleanly keep the native CSS frosted backdrop-filter fallback.
 */
function initLiquidGlass() {
    const isChromium = Boolean(window.chrome) && !/Firefox/i.test(navigator.userAgent);
    if (!isChromium) return;

    const reducedTransparencyQuery = window.matchMedia("(prefers-reduced-transparency: reduce)");
    const navCurrent = document.getElementById("nav-current");
    const navList = document.getElementById("nav-list");
    const searchField = document.getElementById("search-field");

    const targets = [
        navCurrent && {
            el: navCurrent,
            id: "lg-nav-current",
            bezelRatio: 0.78,
            thickness: 86,
            blur: 0.9,
            scaleRatio: 0.88,
            specularOpacity: 0.44,
            specularSaturation: 6
        },
        navList && {
            el: navList,
            id: "lg-nav-list",
            bezelRatio: 0.8,
            thickness: 58,
            blur: 1.6,
            scaleRatio: 0.7,
            specularOpacity: 0.36,
            specularSaturation: 4
        },
        searchField && {
            el: searchField,
            id: "lg-search-field",
            bezelRatio: 0.78,
            thickness: 88,
            blur: 1.8,
            scaleRatio: 0.88,
            specularOpacity: 0.44,
            specularSaturation: 6
        }
    ].filter(Boolean);

    if (targets.length === 0) return;

    // Exact vector Snell's law displacement profile for Apple's convex squircle:
    // y = (1 - (1 - x)^4)^(1/4), air (n1 = 1.0) -> glass (n2 = 1.5).
    function buildRefractionProfile(glassThickness, bezelWidth, refractiveIndex = 1.5, samples = 128) {
        const eta = 1 / refractiveIndex;
        const squircle = (x) => {
            const clamped = Math.max(0, Math.min(1, x));
            return Math.pow(Math.max(0, 1 - Math.pow(1 - clamped, 4)), 0.25);
        };

        function refract(nx, ny) {
            const dot = ny;
            const k = 1 - eta * eta * (1 - dot * dot);
            if (k < 0) return null;
            const kSqrt = Math.sqrt(k);
            return [-(eta * dot + kSqrt) * nx, eta - (eta * dot + kSqrt) * ny];
        }

        const displacements = new Float32Array(samples);
        let maxDisplacement = 0;

        for (let i = 0; i < samples; i++) {
            const x = i / samples;
            const y = squircle(x);
            const dx = x < 1 ? 0.0001 : -0.0001;
            const derivative = (squircle(x + dx) - y) / dx;
            const mag = Math.hypot(derivative, 1);
            const ray = refract(-derivative / mag, -1 / mag);
            if (ray && Math.abs(ray[1]) > 0.0001) {
                const remainingHeight = y * bezelWidth + glassThickness;
                const disp = ray[0] * (remainingHeight / ray[1]);
                displacements[i] = disp;
                if (Math.abs(disp) > maxDisplacement) maxDisplacement = Math.abs(disp);
            }
        }

        return { displacements, maxDisplacement };
    }

    // Generate Retina-crisp 3-slice rounded-rectangle displacement + specular maps (left cap,
    // 1px horizontally repeatable middle strip, right cap). Because a rounded rect's center band
    // is translationally invariant along X, any width W >= 2R composes identically at 60/120fps
    // by updating SVG feImage coordinates alone — with zero canvas work during width morphs.
    function createGlassSlices(cssHeight, cssRadius, bezelWidth, profile) {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const height = Math.max(8, Math.round(cssHeight * ratio));
        const clampedRadius = Math.max(2, Math.min(cssRadius, cssHeight / 2));
        const effectiveBezel = Math.max(3, Math.min(bezelWidth, clampedRadius - 1));

        const capCssWidth = Math.max(2, Math.ceil(clampedRadius));
        const capWidth = Math.max(2, Math.round(capCssWidth * ratio));
        const radiusPx = clampedRadius * ratio;
        const bezelPx = effectiveBezel * ratio;
        const radiusSq = radiusPx * radiusPx;
        const radiusPlusOneSq = (radiusPx + ratio) * (radiusPx + ratio);
        const radiusMinusBezelSq = Math.max(0, radiusPx - bezelPx) ** 2;
        const heightBetween = height - radiusPx * 2;

        // Kube.io directional rim light (-60deg catches opposing top-left & bottom-right arcs)
        // with an exact 1 CSS px radius profile for a razor-sharp Apple Liquid Glass edge.
        const specAngle = -Math.PI / 3;
        const specVx = Math.cos(specAngle);
        const specVy = Math.sin(specAngle);
        const rimWidthPx = 1.0 * ratio;
        const { displacements, maxDisplacement } = profile;
        const sampleCount = displacements.length;

        function renderSlice(sliceWidth, dxForX) {
            const dispCanvas = document.createElement("canvas");
            dispCanvas.width = sliceWidth;
            dispCanvas.height = height;
            const dispCtx = dispCanvas.getContext("2d");
            const dispImg = dispCtx.createImageData(sliceWidth, height);
            const dispData = dispImg.data;
            // Neutral displacement (R=128, G=128, B=0, A=255) across flat interior
            new Uint32Array(dispData.buffer).fill(0xff008080);

            const specCanvas = document.createElement("canvas");
            specCanvas.width = sliceWidth;
            specCanvas.height = height;
            const specCtx = specCanvas.getContext("2d");
            const specImg = specCtx.createImageData(sliceWidth, height);
            const specData = specImg.data;

            for (let y = 0; y < height; y++) {
                const isOnTop = y < radiusPx;
                const isOnBottom = y >= height - radiusPx;
                const dy = isOnTop ? y - radiusPx : isOnBottom ? y - radiusPx - heightBetween : 0;

                for (let x = 0; x < sliceWidth; x++) {
                    const dx = dxForX(x);
                    const distSq = dx * dx + dy * dy;

                    if (distSq > radiusPlusOneSq || distSq < radiusMinusBezelSq) continue;

                    const dist = Math.sqrt(distSq);
                    if (dist < 0.0001) continue;

                    const idx = (y * sliceWidth + x) * 4;
                    const distFromSide = radiusPx - dist;
                    const edgeOpacity = distSq < radiusSq ? 1 : Math.max(0, 1 - (dist - radiusPx) / ratio);
                    const cos = dx / dist;
                    const sinOut = dy / dist;

                    if (distFromSide >= 0 && maxDisplacement > 0) {
                        const sampleIdx = Math.min(sampleCount - 1, Math.floor((distFromSide / bezelPx) * sampleCount));
                        const normMag = displacements[sampleIdx] / maxDisplacement;
                        dispData[idx] = Math.round(128 - cos * normMag * 127 * edgeOpacity);
                        dispData[idx + 1] = Math.round(128 - sinOut * normMag * 127 * edgeOpacity);
                        dispData[idx + 2] = 0;
                        dispData[idx + 3] = 255;
                    }

                    // Razor-sharp 1-2 CSS px specular rim matching kube.io's Liquid Glass highlight
                    const rimArg = 1 - (1 - distFromSide / rimWidthPx) ** 2;
                    if (rimArg > 0) {
                        const dot = Math.abs(cos * specVx + (-sinOut) * specVy);
                        const coeff = dot * Math.sqrt(rimArg);
                        const color = 255 * coeff;
                        const alpha = color * coeff * edgeOpacity;
                        specData[idx] = Math.round(color);
                        specData[idx + 1] = Math.round(color);
                        specData[idx + 2] = Math.round(color);
                        specData[idx + 3] = Math.round(alpha);
                    }
                }
            }

            dispCtx.putImageData(dispImg, 0, 0);
            specCtx.putImageData(specImg, 0, 0);

            return {
                dispUrl: dispCanvas.toDataURL("image/png"),
                specUrl: specCanvas.toDataURL("image/png")
            };
        }

        const left = renderSlice(capWidth, (x) => (x < radiusPx ? x - radiusPx : 0));
        const mid = renderSlice(1, () => 0);
        const right = renderSlice(capWidth, (x) => (x >= capWidth - radiusPx ? x - (capWidth - radiusPx) : 0));

        return {
            capCssWidth,
            dispLeftUrl: left.dispUrl,
            dispMidUrl: mid.dispUrl,
            dispRightUrl: right.dispUrl,
            specLeftUrl: left.specUrl,
            specMidUrl: mid.specUrl,
            specRightUrl: right.specUrl
        };
    }

    const svg = document.createElementNS(SVG_NS, "svg");
    svg.id = "liquid-glass-defs";
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = "position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;";
    const defs = document.createElementNS(SVG_NS, "defs");
    svg.append(defs);
    document.body.append(svg);

    function createSvgEl(tag, attrs) {
        const el = document.createElementNS(SVG_NS, tag);
        for (const [key, value] of Object.entries(attrs)) {
            el.setAttribute(key, String(value));
        }
        return el;
    }

    function createSliceMerge(prefix, outputResult) {
        const midNode = createSvgEl("feImage", {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            preserveAspectRatio: "none",
            result: `${prefix}_mid`
        });
        const leftNode = createSvgEl("feImage", {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            preserveAspectRatio: "none",
            result: `${prefix}_left`
        });
        const rightNode = createSvgEl("feImage", {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            preserveAspectRatio: "none",
            result: `${prefix}_right`
        });
        const mergeNode = createSvgEl("feMerge", { result: outputResult });
        mergeNode.append(
            createSvgEl("feMergeNode", { in: `${prefix}_mid` }),
            createSvgEl("feMergeNode", { in: `${prefix}_left` }),
            createSvgEl("feMergeNode", { in: `${prefix}_right` })
        );
        return { leftNode, midNode, rightNode, mergeNode };
    }

    const instances = targets.map((config) => {
        const filter = createSvgEl("filter", {
            id: config.id,
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            filterUnits: "userSpaceOnUse",
            primitiveUnits: "userSpaceOnUse",
            "color-interpolation-filters": "sRGB"
        });

        // Kube.io SVG filter graph: blur -> 3-slice displace -> saturate along 3-slice specular rim -> blend white rim
        const blurNode = createSvgEl("feGaussianBlur", {
            in: "SourceGraphic",
            stdDeviation: config.blur,
            edgeMode: "duplicate",
            result: "blurred_source"
        });
        const dispSlices = createSliceMerge("disp", "displacement_map");
        const dispNode = createSvgEl("feDisplacementMap", {
            in: "blurred_source",
            in2: "displacement_map",
            scale: 0,
            xChannelSelector: "R",
            yChannelSelector: "G",
            result: "displaced"
        });
        const satNode = createSvgEl("feColorMatrix", {
            in: "displaced",
            type: "saturate",
            values: config.specularSaturation,
            result: "displaced_saturated"
        });
        const specSlices = createSliceMerge("spec", "specular_layer");
        const specSatComposite = createSvgEl("feComposite", {
            in: "displaced_saturated",
            in2: "specular_layer",
            operator: "in",
            result: "specular_saturated"
        });
        const specFade = createSvgEl("feComponentTransfer", {
            in: "specular_layer",
            result: "specular_faded"
        });
        specFade.append(createSvgEl("feFuncA", {
            type: "linear",
            slope: config.specularOpacity
        }));
        const blendSat = createSvgEl("feBlend", {
            in: "specular_saturated",
            in2: "displaced",
            mode: "normal",
            result: "with_saturation"
        });
        const blendSpec = createSvgEl("feBlend", {
            in: "specular_faded",
            in2: "with_saturation",
            mode: "normal"
        });

        filter.append(
            blurNode,
            dispSlices.midNode,
            dispSlices.leftNode,
            dispSlices.rightNode,
            dispSlices.mergeNode,
            dispNode,
            satNode,
            specSlices.midNode,
            specSlices.leftNode,
            specSlices.rightNode,
            specSlices.mergeNode,
            specSatComposite,
            specFade,
            blendSat,
            blendSpec
        );
        defs.append(filter);

        return {
            config,
            filter,
            dispNode,
            dispSlices,
            specSlices,
            lastSliceKey: "",
            lastWidth: 0,
            capCssWidth: 0,
            morphRaf: 0
        };
    });

    function disableAll() {
        for (const inst of instances) {
            if (inst.morphRaf) {
                cancelAnimationFrame(inst.morphRaf);
                inst.morphRaf = 0;
            }
            inst.config.el.classList.remove("has-liquid-glass");
            inst.config.el.style.removeProperty("backdrop-filter");
            inst.config.el.style.removeProperty("-webkit-backdrop-filter");
        }
    }

    // Cache 3-slice assets by vertical geometry (height, radius, bezel, thickness, dpr).
    // Any width change (nav label swap OR live mobile search expansion) reuses the exact same slices.
    const sliceCache = new Map();
    const maxCacheEntries = 16;

    function getCachedSlices(sliceKey, height, radius, bezel, thickness) {
        if (sliceCache.has(sliceKey)) {
            const cached = sliceCache.get(sliceKey);
            sliceCache.delete(sliceKey);
            sliceCache.set(sliceKey, cached);
            return cached;
        }
        const profile = buildRefractionProfile(thickness, bezel);
        const slices = createGlassSlices(height, radius, bezel, profile);
        const entry = { maxDisplacement: profile.maxDisplacement, slices };
        sliceCache.set(sliceKey, entry);
        if (sliceCache.size > maxCacheEntries) {
            const oldestKey = sliceCache.keys().next().value;
            sliceCache.delete(oldestKey);
        }
        return entry;
    }

    function applyFilterWidth(inst, width) {
        if (width < 8 || !inst.capCssWidth) return;
        const roundedWidth = Math.round(width);
        if (roundedWidth === inst.lastWidth) return;
        inst.lastWidth = roundedWidth;

        const cap = Math.min(inst.capCssWidth, Math.floor(roundedWidth / 2));
        const midWidth = Math.max(0, roundedWidth - cap * 2);
        const rightX = roundedWidth - cap;

        inst.filter.setAttribute("width", String(roundedWidth));

        // Tuck the opaque displacement middle strip 0.5px behind the caps to eliminate subpixel seams.
        inst.dispSlices.leftNode.setAttribute("width", String(cap));
        inst.dispSlices.midNode.setAttribute("x", String(Math.max(0, cap - 0.5)));
        inst.dispSlices.midNode.setAttribute("width", String(midWidth + 1));
        inst.dispSlices.rightNode.setAttribute("x", String(rightX));
        inst.dispSlices.rightNode.setAttribute("width", String(cap));

        // Keep translucent specular slices flush edge-to-edge so alpha never doubles.
        inst.specSlices.leftNode.setAttribute("width", String(cap));
        inst.specSlices.midNode.setAttribute("x", String(cap));
        inst.specSlices.midNode.setAttribute("width", String(midWidth));
        inst.specSlices.rightNode.setAttribute("x", String(rightX));
        inst.specSlices.rightNode.setAttribute("width", String(cap));
    }

    function syncInstance(inst) {
        if (reducedTransparencyQuery.matches) return;

        const { el, id, bezelRatio, thickness, scaleRatio } = inst.config;
        // Measure unscaled layout box so transform-based focus springs never force map rebuilds.
        const width = Math.round(el.offsetWidth);
        const height = Math.round(el.offsetHeight);
        if (width < 8 || height < 8) return;

        const computedRadius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
        const radius = Math.round(Math.min(computedRadius, width / 2, height / 2));
        const bezel = Math.max(8, Math.min(radius - 1, Math.round(radius * bezelRatio)));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const sliceKey = `h${height}r${radius}b${bezel}t${thickness}d${dpr}`;

        if (sliceKey !== inst.lastSliceKey) {
            inst.lastSliceKey = sliceKey;
            inst.lastWidth = 0;
            const { maxDisplacement, slices } = getCachedSlices(sliceKey, height, radius, bezel, thickness);
            inst.capCssWidth = slices.capCssWidth;

            inst.filter.setAttribute("height", String(height));
            inst.dispNode.setAttribute("scale", String(Math.round(maxDisplacement * scaleRatio * 10) / 10));

            for (const node of [inst.dispSlices.leftNode, inst.dispSlices.midNode, inst.dispSlices.rightNode, inst.specSlices.leftNode, inst.specSlices.midNode, inst.specSlices.rightNode]) {
                node.setAttribute("height", String(height));
            }
            inst.dispSlices.leftNode.setAttribute("href", slices.dispLeftUrl);
            inst.dispSlices.midNode.setAttribute("href", slices.dispMidUrl);
            inst.dispSlices.rightNode.setAttribute("href", slices.dispRightUrl);
            inst.specSlices.leftNode.setAttribute("href", slices.specLeftUrl);
            inst.specSlices.midNode.setAttribute("href", slices.specMidUrl);
            inst.specSlices.rightNode.setAttribute("href", slices.specRightUrl);
        }

        applyFilterWidth(inst, width);
        el.classList.add("has-liquid-glass");
        el.style.backdropFilter = `url(#${id})`;
        el.style.webkitBackdropFilter = `url(#${id})`;
    }

    function startWidthMorphTracking(inst) {
        if (reducedTransparencyQuery.matches || !inst.lastSliceKey) return;
        if (inst.morphRaf) cancelAnimationFrame(inst.morphRaf);

        const startedAt = performance.now();
        function step(now) {
            inst.morphRaf = 0;
            if (reducedTransparencyQuery.matches) return;
            applyFilterWidth(inst, inst.config.el.offsetWidth);
            if (now - startedAt < 650) {
                inst.morphRaf = requestAnimationFrame(step);
            }
        }
        inst.morphRaf = requestAnimationFrame(step);
    }

    function stopWidthMorphTracking(inst) {
        if (inst.morphRaf) {
            cancelAnimationFrame(inst.morphRaf);
            inst.morphRaf = 0;
        }
        syncInstance(inst);
    }

    const pending = new Set();
    let syncRaf = 0;

    function flushPending() {
        syncRaf = 0;
        for (const item of pending) syncInstance(item);
        pending.clear();
    }

    function scheduleSync(inst) {
        if (reducedTransparencyQuery.matches) return;
        pending.add(inst);
        if (syncRaf) return;
        syncRaf = requestAnimationFrame(flushPending);
    }

    const resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
            const inst = instances.find((item) => item.config.el === entry.target);
            if (inst) scheduleSync(inst);
        }
    });

    for (const inst of instances) {
        resizeObserver.observe(inst.config.el);
        inst.config.el.addEventListener("transitionrun", (event) => {
            if (event.target === inst.config.el && event.propertyName === "width") {
                startWidthMorphTracking(inst);
            }
        });
        inst.config.el.addEventListener("transitionend", (event) => {
            if (event.target === inst.config.el && event.propertyName === "width") {
                stopWidthMorphTracking(inst);
            }
        });
        inst.config.el.addEventListener("transitioncancel", (event) => {
            if (event.target === inst.config.el && event.propertyName === "width") {
                stopWidthMorphTracking(inst);
            }
        });
    }

    function applyState() {
        if (reducedTransparencyQuery.matches) {
            disableAll();
            return;
        }
        for (const inst of instances) scheduleSync(inst);
    }

    applyState();
    (document.fonts?.ready ?? Promise.resolve()).then(applyState);
    reducedTransparencyQuery.addEventListener?.("change", applyState);
}

/**
 * Section navigation: a disclosure menu generated from each <section>'s id and heading,
 * with a scroll spy that keeps the current section name up to date.
 */
function initSectionNav() {
    const toggle = document.getElementById("nav-current");
    const list = document.getElementById("nav-list");
    const currentSectionName = document.getElementById("current-section-name");
    const sections = Array.from(document.querySelectorAll("section[id]"));

    if (!toggle || !list || !currentSectionName || sections.length === 0) return;

    function syncNavMetrics() {
        const rect = toggle.getBoundingClientRect();
        if (rect.width <= 0) return;
        document.documentElement.style.setProperty("--nav-right", `${Math.ceil(rect.right)}px`);
        document.documentElement.style.setProperty("--nav-height", `${Math.round(rect.height)}px`);
    }

    const navMetricsObserver = new ResizeObserver(syncNavMetrics);
    navMetricsObserver.observe(toggle);
    window.addEventListener("resize", syncNavMetrics, { passive: true });
    syncNavMetrics();

    function getSectionName(section) {
        const heading = section.querySelector("h2");
        if (heading) return heading.textContent.trim();
        return section.id.charAt(0).toUpperCase() + section.id.slice(1);
    }

    function setMenuOpen(isOpen) {
        list.classList.toggle("show", isOpen);
        toggle.classList.toggle("active", isOpen);
        toggle.setAttribute("aria-expanded", String(isOpen));
    }

    const navButtons = new Map();

    for (const section of sections) {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "nav-item";
        button.textContent = getSectionName(section);
        button.addEventListener("click", () => {
            // The scroll offset comes from `scroll-margin-top`, the easing from `scroll-behavior`.
            section.scrollIntoView();
            setMenuOpen(false);
        });

        item.append(button);
        list.append(item);
        navButtons.set(section, button);
    }

    toggle.addEventListener("click", () => {
        setMenuOpen(!list.classList.contains("show"));
    });

    document.addEventListener("click", (event) => {
        if (!toggle.contains(event.target) && !list.contains(event.target)) setMenuOpen(false);
    });

    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !list.classList.contains("show")) return;
        setMenuOpen(false);
        toggle.focus();
    });

    // A section becomes current when it crosses a line 15% below the top of the viewport.
    const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;

            currentSectionName.textContent = getSectionName(entry.target);
            requestAnimationFrame(syncNavMetrics);
            for (const [section, button] of navButtons) {
                const isCurrent = section === entry.target;
                button.classList.toggle("active", isCurrent);
                if (isCurrent) {
                    button.setAttribute("aria-current", "location");
                } else {
                    button.removeAttribute("aria-current");
                }
            }
        }
    }, {
        rootMargin: "-15% 0px -85% 0px",
        threshold: 0
    });

    sections.forEach((section) => observer.observe(section));
}

/**
 * Experience timeline: starts scrolled to the newest role and shows edge fades while it can scroll.
 */
function initTimeline() {
    const shell = document.getElementById("timeline-shell");
    const container = shell?.querySelector(".timeline-container");
    const timeline = document.getElementById("timeline");

    if (!shell || !container || !timeline) return;

    const controls = document.getElementById("timeline-controls");
    const previousButton = controls?.querySelector('[data-scroll="-1"]');
    const nextButton = controls?.querySelector('[data-scroll="1"]');
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const edgeThreshold = 2;

    // Keeps the edge fades and the previous/next buttons in step with the scroll position.
    function updateScrollState() {
        const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
        const canScrollLeft = container.scrollLeft > edgeThreshold;
        const canScrollRight = container.scrollLeft < maxScrollLeft - edgeThreshold;

        shell.classList.toggle("can-scroll-left", canScrollLeft);
        shell.classList.toggle("can-scroll-right", canScrollRight);

        if (!previousButton || !nextButton) return;

        // The buttons replace the scrollbar only while there is something to scroll.
        const overflows = maxScrollLeft > edgeThreshold;
        controls.hidden = !overflows;
        shell.classList.toggle("has-controls", overflows);

        // aria-disabled keeps a button focusable when it reaches the end of the timeline.
        previousButton.setAttribute("aria-disabled", String(!canScrollLeft));
        nextButton.setAttribute("aria-disabled", String(!canScrollRight));
    }

    function alignToNewestRole() {
        container.scrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
        updateScrollState();
    }

    container.addEventListener("scroll", updateScrollState, { passive: true });

    const resizeObserver = new ResizeObserver(updateScrollState);
    resizeObserver.observe(container);
    resizeObserver.observe(timeline);

    controls?.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-scroll]");
        if (!button || button.getAttribute("aria-disabled") === "true") return;

        // Move by most of the visible width, and never by less than one card.
        const firstItem = timeline.firstElementChild;
        const cardStep = firstItem ? firstItem.getBoundingClientRect().width + parseFloat(getComputedStyle(timeline).columnGap || "0") : 0;
        const step = Math.max(container.clientWidth * 0.8, cardStep);

        container.scrollBy({
            left: Number(button.dataset.scroll) * step,
            behavior: reducedMotionQuery.matches ? "auto" : "smooth"
        });
    });

    timeline.querySelectorAll("img[data-auto-background]").forEach((logo) => {
        if (logo.complete) {
            adjustLogoBackground(logo);
        } else {
            logo.addEventListener("load", () => adjustLogoBackground(logo), { once: true });
        }
    });

    // Scroll snapping is paused while positioning; the final alignment waits for fonts and layout.
    shell.classList.add("is-positioning");
    alignToNewestRole();

    const pageReady = document.readyState === "complete"
        ? Promise.resolve()
        : new Promise((resolve) => window.addEventListener("load", resolve, { once: true }));
    const fontsReady = document.fonts?.ready ?? Promise.resolve();

    Promise.all([pageReady, fontsReady]).then(() => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                alignToNewestRole();
                shell.classList.remove("is-positioning", "is-loading");
            });
        });
    });
}

/**
 * Gives a mostly white logo a dark backing so it stays visible on the default white tile.
 * Only used for experience entries that set neither `logo_bg` nor `logo_theme`.
 */
function adjustLogoBackground(logo) {
    if (logo.naturalWidth === 0) return;

    const sampleStride = 10;
    const minimumAlpha = 20;
    const lightLogoLuminance = 200;

    try {
        const canvas = document.createElement("canvas");
        canvas.width = logo.naturalWidth;
        canvas.height = logo.naturalHeight;

        const context = canvas.getContext("2d");
        context.drawImage(logo, 0, 0);

        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let totalLuminance = 0;
        let sampleCount = 0;

        // Sample every tenth pixel (four bytes each) and skip the transparent ones.
        for (let offset = 0; offset < data.length; offset += sampleStride * 4) {
            if (data[offset + 3] <= minimumAlpha) continue;

            totalLuminance += 0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2];
            sampleCount++;
        }

        if (sampleCount > 0 && totalLuminance / sampleCount > lightLogoLuminance) {
            logo.parentElement.style.backgroundColor = "#1d1d1f";
        }
    } catch (error) {
        console.warn("Could not analyze logo for background adjustment:", error);
    }
}

/**
 * Publications: abstract toggles, lazy preview media, sticky search pill, and filtering.
 */
function initPublications() {
    const container = document.getElementById("publications-container");
    if (!container) return;

    initAbstractToggles(container);
    initLazyMedia(container);
    initStickySearch();
    initPublicationSearch(container);
}

/**
 * Coordinates the native sticky publication search pill: subtle elevation when floating over
 * scrolled cards, compact phone placeholder, and full-width focus expansion on small phones.
 */
function initStickySearch() {
    const field = document.getElementById("search-field");
    const input = document.getElementById("publicationSearch");
    const navList = document.getElementById("nav-list");
    const navCurrent = document.getElementById("nav-current");

    if (!field || !input) return;

    const tabletQuery = window.matchMedia("(max-width: 768px)");
    const phoneQuery = window.matchMedia("(max-width: 600px)");
    let scrollRaf = 0;

    function syncPlaceholder() {
        const isCompactPhone = phoneQuery.matches && !document.body.classList.contains("search-mobile-expanded");
        input.placeholder = isCompactPhone ? "Search" : "Search publications";
    }

    function setMobileExpanded(expanded) {
        document.body.classList.toggle("search-mobile-expanded", expanded && phoneQuery.matches);
        syncPlaceholder();
    }

    function updateStickyState() {
        scrollRaf = 0;
        const stickyTop = tabletQuery.matches ? 16 : 24;
        const rect = field.getBoundingClientRect();
        // A sticky pill sitting at its sticky threshold floats over scrolling cards.
        const isStuck = rect.top <= stickyTop + 4 && window.scrollY > 0;
        field.classList.toggle("is-stuck", isStuck);
    }

    function onScrollOrResize() {
        if (scrollRaf) return;
        scrollRaf = requestAnimationFrame(updateStickyState);
    }

    field.addEventListener("pointerdown", (event) => {
        if (event.target === input || event.target.closest("button")) return;
        event.preventDefault();
        input.focus();
    });

    input.addEventListener("focus", () => {
        if (phoneQuery.matches) {
            if (navList?.classList.contains("show")) {
                navList.classList.remove("show");
                navCurrent?.classList.remove("active");
                navCurrent?.setAttribute("aria-expanded", "false");
            }
            setMobileExpanded(true);
        }
    });

    input.addEventListener("blur", () => {
        setMobileExpanded(false);
    });

    phoneQuery.addEventListener?.("change", () => {
        setMobileExpanded(document.activeElement === input);
        onScrollOrResize();
    });

    tabletQuery.addEventListener?.("change", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });

    syncPlaceholder();
    updateStickyState();
}

function initAbstractToggles(container) {
    // The whole card toggles its abstract, except for links and native video controls.
    container.addEventListener("click", (event) => {
        if (event.target.closest("a, video[controls]")) return;
        if (window.getSelection()?.toString().trim()) return;

        const card = event.target.closest(".publication-card-custom.pointer");
        if (!card) return;

        const isExpanded = card.classList.toggle("expanded");
        card.querySelector(".abstract-toggle")?.setAttribute("aria-expanded", String(isExpanded));
    });
}

function initLazyMedia(container) {
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const videos = container.querySelectorAll("video.lazy-video");
    const visibleVideos = new Set();

    function syncVideoPlayback() {
        for (const video of visibleVideos) {
            const isHidden = Boolean(video.closest("[hidden]"));
            if (!document.hidden && !reducedMotionQuery.matches && !isHidden) {
                video.play().catch(() => {});
            } else {
                video.pause();
            }
        }
    }

    // Play previews only while visible in an active tab; reduced-motion visitors get controls instead.
    const playbackObserver = new IntersectionObserver((entries) => {
        for (const { target: video, intersectionRatio } of entries) {
            if (intersectionRatio >= 0.15) {
                visibleVideos.add(video);
                if (!document.hidden && !reducedMotionQuery.matches && !video.closest("[hidden]")) {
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

    document.addEventListener("visibilitychange", syncVideoPlayback);
    reducedMotionQuery.addEventListener?.("change", () => {
        for (const video of container.querySelectorAll("video")) {
            if (!video.classList.contains("lazy-video")) {
                video.controls = reducedMotionQuery.matches;
            }
        }
        syncVideoPlayback();
    });

    // Posters load well ahead of the viewport so a frame is ready before the video is.
    const posterObserver = new IntersectionObserver((entries, observer) => {
        for (const { target: video, isIntersecting } of entries) {
            if (!isIntersecting) continue;

            video.poster = video.dataset.poster;
            observer.unobserve(video);
        }
    }, {
        rootMargin: "500px 0px",
        threshold: 0.01
    });

    const sourceObserver = new IntersectionObserver((entries, observer) => {
        for (const { target: video, isIntersecting } of entries) {
            if (!isIntersecting) continue;

            video.src = video.dataset.src;
            video.controls = reducedMotionQuery.matches;
            video.load();
            video.classList.remove("lazy-video");
            playbackObserver.observe(video);
            observer.unobserve(video);
        }
    }, {
        rootMargin: "50px 0px",
        threshold: 0.01
    });

    for (const video of videos) {
        sourceObserver.observe(video);
        if (video.dataset.poster) posterObserver.observe(video);
    }

    // Media errors do not bubble, so listen during capture and hide previews that fail to load.
    container.addEventListener("error", (event) => {
        if (event.target.matches("img, video")) event.target.hidden = true;
    }, true);
}

function initPublicationSearch(container) {
    const input = document.getElementById("publicationSearch");
    const field = document.getElementById("search-field");
    const status = document.getElementById("publication-search-status");
    const emptyState = document.getElementById("publication-empty");
    const emptyTerm = document.getElementById("publication-empty-term");
    const clearButton = document.getElementById("publication-search-clear");
    const inlineClearButton = document.getElementById("publication-search-clear-inline");

    if (!input) return;

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    // Searchable text per card: venue, title, authors, abstract, and the paper URL.
    const entries = Array.from(container.children, (item) => {
        const fields = Array.from(
            item.querySelectorAll(".venue-badge, .publication-title, .publication-authors, .abstract-content"),
            (element) => element.textContent
        );
        const paperLink = item.querySelector("a[data-paper-link]");
        if (paperLink) fields.push(paperLink.getAttribute("href"));

        return { item, text: fields.join("\n").toLowerCase() };
    });

    function filterPublications(fromUserInput = false) {
        const rawValue = input.value;
        const trimmed = rawValue.trim();
        const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
        let matchCount = 0;

        for (const { item, text } of entries) {
            const isMatch = tokens.every((token) => text.includes(token));
            item.hidden = !isMatch;
            if (!isMatch) {
                const video = item.querySelector("video");
                if (video && !video.paused) video.pause();
            }
            if (isMatch) matchCount++;
        }

        field?.classList.toggle("has-query", rawValue !== "");

        if (inlineClearButton) {
            inlineClearButton.hidden = rawValue === "";
        }

        if (status) {
            status.textContent = tokens.length > 0 ? `${matchCount} of ${entries.length} publications shown` : "";
        }

        if (emptyState) {
            emptyState.hidden = matchCount > 0;
            if (emptyTerm) emptyTerm.textContent = trimmed;
        }

        // Wait a frame so browser scroll-clamping after hiding cards has settled, then keep
        // filtered results and the Publications header cleanly framed below the floating chrome.
        if (fromUserInput && tokens.length > 0 && field) {
            requestAnimationFrame(() => {
                const publicationsSection = document.getElementById("publications");
                const firstMatch = entries.find((entry) => !entry.item.hidden)?.item;
                const navClearTop = window.matchMedia("(max-width: 768px)").matches ? 68 : 82;
                const clearTop = field.getBoundingClientRect().bottom + 16;

                if (!publicationsSection) return;
                const secTop = publicationsSection.getBoundingClientRect().top;
                const firstNearTop = !firstMatch || (firstMatch.getBoundingClientRect().top - secTop) < 160;
                if (firstNearTop && secTop < navClearTop) {
                    const targetY = Math.max(0, window.scrollY + secTop - navClearTop);
                    window.scrollTo({
                        top: targetY,
                        behavior: reducedMotionQuery.matches ? "auto" : "smooth"
                    });
                } else if (firstMatch && firstMatch.getBoundingClientRect().top < clearTop) {
                    const targetY = Math.max(0, window.scrollY + firstMatch.getBoundingClientRect().top - clearTop);
                    window.scrollTo({
                        top: targetY,
                        behavior: reducedMotionQuery.matches ? "auto" : "smooth"
                    });
                }
            });
        }
    }

    // Prevent the inline clear tap from blurring the docked mobile input before clearing.
    inlineClearButton?.addEventListener("pointerdown", (event) => {
        event.preventDefault();
    });

    inlineClearButton?.addEventListener("click", () => {
        input.value = "";
        filterPublications(true);
        input.focus();
    });

    clearButton?.addEventListener("click", () => {
        input.value = "";
        filterPublications(true);
        input.focus();
    });

    input.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        if (input.value !== "") {
            input.value = "";
            filterPublications(true);
        } else {
            input.blur();
        }
    });

    // Quick keyboard shortcut: pressing "/" jumps cleanly to publication search.
    document.addEventListener("keydown", (event) => {
        if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
        const active = document.activeElement;
        if (active && (active.matches("input, textarea, select") || active.isContentEditable)) return;

        event.preventDefault();
        const publicationsSection = document.getElementById("publications");
        if (publicationsSection && publicationsSection.getBoundingClientRect().top > window.innerHeight * 0.5) {
            publicationsSection.scrollIntoView({ behavior: reducedMotionQuery.matches ? "auto" : "smooth" });
        }
        input.focus({ preventScroll: true });
    });

    let debounceTimer;
    input.addEventListener("input", () => {
        const hasValue = input.value !== "";
        field?.classList.toggle("has-query", hasValue);
        if (inlineClearButton) inlineClearButton.hidden = !hasValue;
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => filterPublications(true), SEARCH_DEBOUNCE_MS);
    });

    // Browsers can restore the field's text on reload or back navigation.
    if (input.value) filterPublications(false);
}

function initFooterYear() {
    const year = document.getElementById("current-year");
    if (year) year.textContent = String(new Date().getFullYear());
}
