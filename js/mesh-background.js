import { mediaQueries, onMediaChange } from "./media-queries.js";

const MAX_BUFFER_DIMENSION = 256;
const MIN_BUFFER_DIMENSION = 64;
const TARGET_FRAME_INTERVAL_MS = 1000 / 30;
const MAX_DELTA_SECONDS = 0.1;

const VERTEX_SHADER_SOURCE = `
    attribute vec2 aPosition;
    varying vec2 vUv;

    void main() {
        vUv = aPosition * 0.5 + 0.5;
        gl_Position = vec4(aPosition, 0.0, 1.0);
    }
`;

const FRAGMENT_SHADER_SOURCE = `
    precision mediump float;

    varying vec2 vUv;
    uniform float uTime;
    uniform vec2 uResolution;

    // Pastel palette anchored to the page's #f7f8fb -> #eceff4 backdrop.
    const vec3 COLOR_PEARL = vec3(0.969, 0.974, 0.986);
    const vec3 COLOR_SKY = vec3(0.902, 0.933, 0.984);
    const vec3 COLOR_PERIWINKLE = vec3(0.933, 0.941, 0.980);
    const vec3 COLOR_BLUSH = vec3(0.962, 0.957, 0.972);
    const vec3 COLOR_SLATE = vec3(0.925, 0.937, 0.957);

    mat2 rotate2d(float angle) {
        float s = sin(angle);
        float c = cos(angle);
        return mat2(c, -s, s, c);
    }

    void main() {
        vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
        vec2 point = (vUv - 0.5) * aspect;
        float t = uTime * 0.16;

        // Subtle central swirl.
        float radius = length(point);
        point = rotate2d(0.1 * exp(-radius * 1.35) * (1.0 + 0.25 * sin(t * 0.7))) * point;

        // Two-stage domain warp for organic drift.
        vec2 warped = point;
        warped += 0.26 * vec2(
            sin(point.y * 2.1 + t * 1.15) + 0.5 * cos(point.x * 1.7 - t * 0.85),
            cos(point.x * 2.0 - t * 1.05) + 0.5 * sin(point.y * 1.8 + t * 0.9)
        );
        warped += 0.14 * vec2(
            sin(warped.y * 3.2 - t * 0.7),
            cos(warped.x * 3.1 + t * 0.8)
        );

        // Five color anchors orbiting along gentle Lissajous paths.
        vec2 spot0 = vec2(-0.42 + 0.24 * sin(t * 0.8), 0.34 + 0.22 * cos(t * 0.65)) * aspect;
        vec2 spot1 = vec2(-0.36 + 0.28 * cos(t * 0.55 + 1.1), 0.36 + 0.22 * sin(t * 0.72)) * aspect;
        vec2 spot2 = vec2(0.42 + 0.26 * sin(t * 0.62 + 2.4), 0.18 + 0.28 * cos(t * 0.58)) * aspect;
        vec2 spot3 = vec2(0.28 + 0.30 * cos(t * 0.48 + 4.1), -0.34 + 0.24 * sin(t * 0.66)) * aspect;
        vec2 spot4 = vec2(-0.22 + 0.24 * sin(t * 0.52 + 5.2), -0.38 + 0.22 * cos(t * 0.6)) * aspect;

        float weight0 = exp(-dot(warped - spot0, warped - spot0) * 1.65);
        float weight1 = exp(-dot(warped - spot1, warped - spot1) * 1.85);
        float weight2 = exp(-dot(warped - spot2, warped - spot2) * 1.75);
        float weight3 = 0.45 * exp(-dot(warped - spot3, warped - spot3) * 2.15);
        float weight4 = exp(-dot(warped - spot4, warped - spot4) * 1.60);

        float totalWeight = weight0 + weight1 + weight2 + weight3 + weight4 + 0.001;
        vec3 color = (
            COLOR_PEARL * weight0 +
            COLOR_SKY * weight1 +
            COLOR_PERIWINKLE * weight2 +
            COLOR_BLUSH * weight3 +
            COLOR_SLATE * weight4
        ) / totalWeight;

        // Preserve a lighter top and cooler base matching the CSS gradient fallback.
        vec3 verticalTone = mix(vec3(0.969, 0.973, 0.984), vec3(0.925, 0.937, 0.957), 1.0 - vUv.y);
        color = mix(color, verticalTone, 0.42);

        // Light 1-LSB dither prevents 8-bit banding across near-white pastels.
        float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        color += (dither - 0.5) / 255.0;

        gl_FragColor = vec4(color, 1.0);
    }
`;

function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    if (!shader) return null;

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
    }

    return shader;
}

function createMeshProgram(gl) {
    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    if (!vertexShader || !fragmentShader) return null;

    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    // Individual shaders are no longer needed once linked into the program.
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        return null;
    }

    const quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const positionAttribute = gl.getAttribLocation(program, "aPosition");
    gl.useProgram(program);
    gl.enableVertexAttribArray(positionAttribute);
    gl.vertexAttribPointer(positionAttribute, 2, gl.FLOAT, false, 0, 0);

    return {
        timeUniform: gl.getUniformLocation(program, "uTime"),
        resolutionUniform: gl.getUniformLocation(program, "uResolution")
    };
}

/**
 * Renders a low-resolution (<= 256px) animated WebGL pastel gradient behind the page and lets
 * the GPU upscale it smoothly. Falls back to the static CSS backdrop if WebGL is unavailable.
 */
export function initMeshBackground() {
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

    let uniforms = createMeshProgram(gl);
    if (!uniforms) return;

    let elapsedSeconds = 0;
    let previousFrameTime = 0;
    let lastRenderTime = 0;
    let animationFrameId = 0;

    function resize() {
        if (!uniforms || gl.isContextLost()) return false;

        // Read the fixed 100lvh canvas box so mobile browser URL bar show/hide never reallocates or stretches the mesh.
        const viewportWidth = Math.max(1, canvas.clientWidth || window.innerWidth);
        const viewportHeight = Math.max(1, canvas.clientHeight || window.innerHeight);
        const downscale = Math.min(1, MAX_BUFFER_DIMENSION / Math.max(viewportWidth, viewportHeight));

        const nextWidth = Math.max(MIN_BUFFER_DIMENSION, Math.round(viewportWidth * downscale));
        const nextHeight = Math.max(MIN_BUFFER_DIMENSION, Math.round(viewportHeight * downscale));
        if (canvas.width === nextWidth && canvas.height === nextHeight) return false;

        canvas.width = nextWidth;
        canvas.height = nextHeight;

        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(uniforms.resolutionUniform, canvas.width, canvas.height);
        return true;
    }

    function renderFrame() {
        if (!uniforms || gl.isContextLost()) return;

        gl.uniform1f(uniforms.timeUniform, elapsedSeconds);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    function stopLoop() {
        if (!animationFrameId) return;
        cancelAnimationFrame(animationFrameId);
        animationFrameId = 0;
    }

    function tick(now) {
        animationFrameId = 0;
        if (document.hidden || mediaQueries.reducedMotion.matches || gl.isContextLost()) return;

        if (previousFrameTime > 0) {
            elapsedSeconds += Math.min(MAX_DELTA_SECONDS, (now - previousFrameTime) / 1000);
        }
        previousFrameTime = now;

        if (now - lastRenderTime >= TARGET_FRAME_INTERVAL_MS) {
            lastRenderTime = now;
            renderFrame();
        }

        animationFrameId = requestAnimationFrame(tick);
    }

    function syncPlayback() {
        stopLoop();
        previousFrameTime = 0;
        renderFrame();

        if (!document.hidden && !mediaQueries.reducedMotion.matches && !gl.isContextLost()) {
            animationFrameId = requestAnimationFrame(tick);
        }
    }

    resize();
    renderFrame();
    canvas.classList.add("is-ready");

    if (!mediaQueries.reducedMotion.matches) {
        animationFrameId = requestAnimationFrame(tick);
    }

    canvas.addEventListener("webglcontextlost", (event) => {
        event.preventDefault();
        stopLoop();
        canvas.classList.remove("is-ready");
    });

    canvas.addEventListener("webglcontextrestored", () => {
        uniforms = createMeshProgram(gl);
        if (!uniforms) return;

        resize();
        canvas.classList.add("is-ready");
        syncPlayback();
    });

    window.addEventListener("resize", () => {
        if (resize()) renderFrame();
    }, { passive: true });

    document.addEventListener("visibilitychange", syncPlayback);
    onMediaChange(mediaQueries.reducedMotion, syncPlayback);
}
