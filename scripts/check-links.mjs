/*
 * Checks external HTTPS links referenced in content/papers.json and index.html.
 * Skips hosts that routinely block automated requests (LinkedIn, X/Twitter, Google Scholar)
 * and runs with bounded concurrency and HEAD -> GET fallback.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { extractTextUrls } from "./render-content.mjs";
import { loadContent, repositoryRoot } from "./site-content.mjs";

const CONCURRENCY = 6;
const REQUEST_TIMEOUT_MS = 15_000;
const IGNORED_HOSTS = new Set([
    "ashmrz.github.io",
    "linkedin.com",
    "www.linkedin.com",
    "openreview.net",
    "twitter.com",
    "x.com",
    "scholar.google.com",
    "schema.org"
]);
const REQUEST_HEADERS = {
    "user-agent": "ashmrz.github.io-link-check/1.0 (+https://ashmrz.github.io/)"
};

async function collectExternalUrls() {
    const urls = new Map();
    const record = (url, source) => {
        try {
            const parsed = new URL(url);
            if (parsed.protocol !== "https:" || IGNORED_HOSTS.has(parsed.hostname)) return;
            if (!urls.has(url)) urls.set(url, new Set());
            urls.get(url).add(source);
        } catch {
            // Invalid URLs are already caught by scripts/validate-content.mjs.
        }
    };

    const { papers } = await loadContent();
    papers.forEach((paper, index) => {
        const label = `papers[${index}] (${paper.title.slice(0, 32)})`;
        if (paper.url) record(paper.url, label);
        if (paper.paper) record(paper.paper, label);
        for (const abstractUrl of extractTextUrls(paper.abstract)) {
            record(abstractUrl, `${label} abstract`);
        }
    });

    const html = await readFile(path.join(repositoryRoot, "index.html"), "utf8");
    for (const match of html.matchAll(/href="(https:\/\/[^"]+)"/g)) {
        record(match[1], "index.html");
    }

    return [...urls.entries()].map(([url, sources]) => ({ url, sources: [...sources] }));
}

async function probeUrl(url) {
    for (const method of ["HEAD", "GET"]) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

        try {
            const response = await fetch(url, {
                method,
                redirect: "follow",
                headers: REQUEST_HEADERS,
                signal: controller.signal
            });
            clearTimeout(timer);

            if (response.ok) return { ok: true, status: response.status };
            if (method === "HEAD" && (response.status === 405 || response.status === 403 || response.status === 501)) {
                continue;
            }
            return { ok: false, status: response.status };
        } catch (error) {
            clearTimeout(timer);
            if (method === "HEAD") continue;
            return { ok: false, status: error.name === "AbortError" ? "TIMEOUT" : error.message };
        }
    }

    return { ok: false, status: "UNKNOWN" };
}

const targets = await collectExternalUrls();
const failures = [];
let cursor = 0;

async function worker() {
    while (cursor < targets.length) {
        const item = targets[cursor++];
        const result = await probeUrl(item.url);
        if (!result.ok) {
            failures.push({ ...item, status: result.status });
        }
    }
}

await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));

if (failures.length > 0) {
    console.error(`Link check failed (${failures.length} of ${targets.length} URLs):`);
    for (const failure of failures) {
        console.error(`- [${failure.status}] ${failure.url} (${failure.sources.join(", ")})`);
    }
    process.exitCode = 1;
} else {
    console.log(`Link check passed: ${targets.length} external URLs reachable.`);
}
