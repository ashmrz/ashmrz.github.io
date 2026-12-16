import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const papersData = JSON.parse(await readFile(path.join(repositoryRoot, "content/papers.json"), "utf8")).papers;
const experienceData = JSON.parse(await readFile(path.join(repositoryRoot, "content/experience.json"), "utf8")).experience;
const galleryData = JSON.parse(await readFile(path.join(repositoryRoot, "content/gallery.json"), "utf8")).videos;

test.describe("Website smoke, layout, and interaction checks", () => {
    test("renders all content with zero errors and no horizontal overflow", async ({ page }) => {
        const consoleErrors = [];
        const pageErrors = [];
        const failedRequests = [];

        page.on("console", (message) => {
            if (message.type() === "error") consoleErrors.push(message.text());
        });
        page.on("pageerror", (error) => pageErrors.push(error.message));
        page.on("response", (response) => {
            if (response.url().startsWith("http://127.0.0.1:4173") && response.status() >= 400) {
                failedRequests.push(`${response.status()} ${response.url()}`);
            }
        });

        await page.goto("/");
        await page.waitForLoadState("networkidle");

        await expect(page.locator(".publication-card")).toHaveCount(papersData.length);
        await expect(page.locator(".timeline-item")).toHaveCount(experienceData.length);
        await expect(page.locator(".gallery-item")).toHaveCount(galleryData.length);
        await expect(page.locator(".profile-company")).toHaveText("NVIDIA");

        const expectedHonors = papersData.filter((paper) => /\([^()]+\)\s*$/.test(paper.venue)).length;
        await expect(page.locator(".publication-card .venue-honor")).toHaveCount(expectedHonors);

        const metrics = await page.evaluate(async () => {
            const portrait = document.querySelector(".profile-image");
            const educationLogos = Array.from(document.querySelectorAll(".education-logo"));
            educationLogos.forEach((logo) => logo.scrollIntoView());
            await Promise.all(educationLogos.map((logo) => (
                logo.complete
                    ? Promise.resolve()
                    : new Promise((resolve) => {
                        logo.addEventListener("load", resolve, { once: true });
                        logo.addEventListener("error", resolve, { once: true });
                    })
            )));
            window.scrollTo(0, 0);
            return {
                scrollWidth: document.documentElement.scrollWidth,
                innerWidth: window.innerWidth,
                portraitLoaded: Boolean(portrait && portrait.complete && portrait.naturalWidth > 0),
                educationLogoCount: educationLogos.length,
                educationLogosLoaded: educationLogos.every((logo) => logo.complete && logo.naturalWidth > 0),
                yearText: document.getElementById("current-year")?.textContent?.trim() || ""
            };
        });

        expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
        expect(metrics.portraitLoaded).toBe(true);
        expect(metrics.educationLogoCount).toBe(2);
        expect(metrics.educationLogosLoaded).toBe(true);
        expect(metrics.yearText).toMatch(/^20\d{2}$/);
        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
        expect(failedRequests).toEqual([]);
    });

    test("section navigation popover opens, navigates cleanly, and dismisses on Escape", async ({ page }) => {
        await page.goto("/");

        const navToggle = page.locator("#nav-current");
        await expect(navToggle).toBeVisible();
        await navToggle.click();

        const navList = page.locator("#nav-list");
        await expect(navList).toBeVisible();
        await expect(navList.locator("button.nav-item")).toHaveText([
            "Home",
            "Experience",
            "Education",
            "Gallery",
            "Publications"
        ]);

        await navList.getByRole("button", { name: "Publications" }).click();
        await expect(navToggle).toHaveAttribute("aria-expanded", "false");

        await expect.poll(async () => {
            return page.evaluate(() => {
                const heading = document.querySelector("#publications .section-title");
                const nav = document.getElementById("section-nav");
                if (!heading || !nav) return -1;
                return heading.getBoundingClientRect().top - nav.getBoundingClientRect().bottom;
            });
        }).toBeGreaterThanOrEqual(-4);

        await navToggle.click();
        await expect(navToggle).toHaveAttribute("aria-expanded", "true");
        await page.keyboard.press("Escape");
        await expect(navToggle).toHaveAttribute("aria-expanded", "false");
    });

    test("experience timeline opens on newest role and supports prev/next controls", async ({ page }) => {
        await page.goto("/");

        const shell = page.locator(".timeline-shell");
        await shell.scrollIntoViewIfNeeded();
        await expect(shell).not.toHaveClass(/is-loading/);

        const newestCompany = experienceData[experienceData.length - 1].company;
        const lastItem = page.locator(".timeline-item").last();
        await expect(lastItem).toContainText(newestCompany);

        const scroller = page.locator(".timeline-container");
        await expect.poll(() => scroller.evaluate((el) => getComputedStyle(el).scrollSnapType)).toBe("none");

        const prevButton = page.locator(".timeline-control").first();
        if (await prevButton.isVisible()) {
            const initialScroll = await scroller.evaluate((el) => el.scrollLeft);
            await prevButton.click();
            await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeLessThan(initialScroll);
        }
    });

    test("fuzzy ranked search handles typos, highlights matches, syncs ?q= URL, and restores order", async ({ page }) => {
        await page.goto("/");

        const searchInput = page.locator("#publicationSearch");
        await searchInput.scrollIntoViewIfNeeded();
        await searchInput.click();
        await expect(searchInput).toBeFocused();

        // Intentional typo ("gausian") should match Gaussian papers via MiniSearch fuzzy matching,
        // and Enter should filter immediately without assigning view-transition-name to glass bars.
        await searchInput.fill("gausian");
        await searchInput.press("Enter");
        await expect(page).toHaveURL(/\?q=gausian$/);
        const searchVtName = await page.locator("#search-field").evaluate((el) => el.style.viewTransitionName);
        expect(searchVtName).toBe("");

        const visibleCards = page.locator("#publications-container > article:not([hidden])");
        await expect.poll(() => visibleCards.count()).toBeGreaterThan(0);
        expect(await visibleCards.count()).toBeLessThan(papersData.length);
        await expect(page.locator("#publication-search-status")).toContainText(`of ${papersData.length} publications shown`);

        // CSS Custom Highlight API marks matched terms without mutating card DOM.
        const highlightSize = await page.evaluate(() => window.CSS?.highlights?.get("search-match")?.size ?? -1);
        expect(highlightSize).toBeGreaterThan(0);

        // Clearing search removes ?q=, clears highlights, and restores original data-pub-index order.
        await page.locator("#publication-search-clear-inline").click();
        await expect(page).not.toHaveURL(/[?&]q=/);
        await expect(visibleCards).toHaveCount(papersData.length);
        const clearedHighlight = await page.evaluate(() => window.CSS?.highlights?.has("search-match") ?? false);
        expect(clearedHighlight).toBe(false);

        const restoredIndices = await page.locator("#publications-container > article").evaluateAll(
            (nodes) => nodes.map((node) => Number(node.dataset.pubIndex))
        );
        expect(restoredIndices).toEqual(papersData.map((_, index) => index));

        // Non-matching query displays empty state and clears cleanly.
        await searchInput.fill("zzznomatch999");
        await expect(page.locator("#publication-empty")).toBeVisible();
        await page.locator("#publication-search-clear").click();
        await expect(page.locator("#publication-empty")).toBeHidden();
        await expect(visibleCards).toHaveCount(papersData.length);

        // Deep link with ?q= pre-filters on initial load, and honor terms rank matching venues first.
        await page.goto("/?q=oral");
        await expect(searchInput).toHaveValue("oral");
        await expect(visibleCards.first().locator(".venue-honor")).toHaveText("Oral");

        await page.goto("/?q=3dgut");
        await expect(searchInput).toHaveValue("3dgut");
        await expect(visibleCards.first()).toContainText("3DGUT");
    });

    test("searching anchors the search bar at its top-most sticky position without exposing prior sections", async ({ page, viewport }) => {
        await page.goto("/");

        const expectedStickyTop = viewport && viewport.width <= 768 ? 16 : 24;
        const searchInput = page.locator("#publicationSearch");
        const visibleCards = page.locator("#publications-container > article:not([hidden])");

        await page.locator(".publication-card").nth(19).scrollIntoViewIfNeeded();
        await searchInput.click();
        await searchInput.fill("3dgut");
        await searchInput.press("Enter");

        await expect(visibleCards).toHaveCount(1);
        await expect(page.locator("#search-suggestions")).toBeHidden();

        const metrics = await page.evaluate(() => {
            const field = document.getElementById("search-field");
            const searchRect = field.getBoundingClientRect();
            const cardRect = document.querySelector("#publications-container > article:not([hidden])").getBoundingClientRect();
            return {
                scrollY: window.scrollY,
                searchTop: searchRect.top,
                searchBottom: searchRect.bottom,
                isStuck: field.classList.contains("is-stuck"),
                cardTop: cardRect.top,
                viewportHeight: window.innerHeight
            };
        });

        expect(metrics.scrollY).toBeGreaterThan(200);
        expect(metrics.isStuck).toBe(true);
        expect(Math.abs(metrics.searchTop - expectedStickyTop)).toBeLessThanOrEqual(2);
        expect(metrics.cardTop).toBeGreaterThanOrEqual(metrics.searchBottom + 12);
        expect(metrics.cardTop).toBeLessThan(metrics.viewportHeight * 0.4);

        // Searching when starting at the section heading should also dock the search bar at top.
        await page.locator("#publication-search-clear-inline").click();
        await expect(visibleCards).toHaveCount(papersData.length);
        await searchInput.blur();
        await page.evaluate(() => {
            const section = document.getElementById("publications");
            const marginTop = parseFloat(getComputedStyle(section).scrollMarginTop) || 84;
            window.scrollTo({ top: Math.round(window.scrollY + section.getBoundingClientRect().top - marginTop), behavior: "instant" });
        });
        await searchInput.click();
        await searchInput.fill("3dgut");
        await searchInput.press("Enter");
        await expect(visibleCards).toHaveCount(1);

        const dockedFromTop = await page.locator("#search-field").evaluate((el) => ({
            top: el.getBoundingClientRect().top,
            isStuck: el.classList.contains("is-stuck")
        }));
        expect(dockedFromTop.isStuck).toBe(true);
        expect(Math.abs(dockedFromTop.top - expectedStickyTop)).toBeLessThanOrEqual(2);

        // Focus directly so Playwright does not synthetically center-scroll the collapsing mobile pill.
        await searchInput.focus();
        await searchInput.fill("zzznomatch999");
        await searchInput.press("Enter");
        await expect(page.locator("#publication-empty")).toBeVisible();
        const emptySearchTop = await page.locator("#search-field").evaluate((el) => el.getBoundingClientRect().top);
        expect(Math.abs(emptySearchTop - expectedStickyTop)).toBeLessThanOrEqual(2);
    });

    test("expanding an abstract keeps preview media dimensions unchanged", async ({ page }) => {
        await page.goto("/");

        const firstCard = page.locator(".publication-card.is-expandable").first();
        await firstCard.scrollIntoViewIfNeeded();
        const mediaBox = firstCard.locator(".publication-media");
        const beforeHeight = (await mediaBox.boundingBox()).height;

        await firstCard.locator(".publication-title").click();
        await expect(firstCard).toHaveClass(/is-expanded/);
        await expect(firstCard.locator(".abstract-toggle")).toHaveAttribute("aria-expanded", "true");

        const afterHeight = (await mediaBox.boundingBox()).height;
        expect(Math.abs(afterHeight - beforeHeight)).toBeLessThanOrEqual(1.5);

        const cosmosCard = page.locator("#cosmos-simulation");
        await cosmosCard.scrollIntoViewIfNeeded();
        await cosmosCard.locator(".publication-title").click();
        await expect(cosmosCard).toHaveClass(/is-expanded/);

        const abstractLinks = cosmosCard.locator(".abstract-content a");
        await expect(abstractLinks).toHaveCount(3);
        const linkMetadata = await abstractLinks.evaluateAll((links) => links.map((link) => ({
            href: link.getAttribute("href"),
            target: link.getAttribute("target"),
            rel: link.getAttribute("rel"),
            text: link.textContent
        })));
        expect(linkMetadata).toEqual([
            {
                href: "https://github.com/nvidia/cosmos",
                target: "_blank",
                rel: "noopener noreferrer",
                text: "github.com/nvidia/cosmos"
            },
            {
                href: "https://huggingface.co/collections/nvidia/cosmos3-examples",
                target: "_blank",
                rel: "noopener noreferrer",
                text: "huggingface.co/collections/nvidia/cosmos3-examples"
            },
            {
                href: "https://research.nvidia.com/labs/cosmos-lab/cosmos-simulation",
                target: "_blank",
                rel: "noopener noreferrer",
                text: "research.nvidia.com/labs/cosmos-lab/cosmos-simulation"
            }
        ]);
    });

    test("long labeled publication abstract expands, reverses mid-animation, and collapses cleanly without nested backdrop filters", async ({ page }) => {
        await page.goto("/");

        const egoplayCard = page.locator(".publication-card.is-expandable", { hasText: "EgoPlay" }).first();
        await egoplayCard.scrollIntoViewIfNeeded();

        const mediaBox = egoplayCard.locator(".publication-media");
        const drawer = egoplayCard.locator(".abstract-content");
        const toggle = egoplayCard.locator(".abstract-toggle");
        const beforeMediaHeight = (await mediaBox.boundingBox()).height;

        const backdropFilters = await egoplayCard.evaluate((card) => ({
            card: getComputedStyle(card).backdropFilter,
            label: getComputedStyle(card.querySelector(".media-composite-label-cell span")).backdropFilter
        }));
        expect(backdropFilters).toEqual({
            card: "none",
            label: "none"
        });

        await toggle.click();
        await expect(egoplayCard).toHaveClass(/is-expanded/);
        await expect(toggle).toHaveAttribute("aria-expanded", "true");

        // Rapidly reverse mid-animation, then expand again and verify it settles to full height.
        await page.waitForTimeout(80);
        await toggle.click();
        await expect(egoplayCard).not.toHaveClass(/is-expanded/);
        await page.waitForTimeout(80);
        await toggle.click();
        await expect(egoplayCard).toHaveClass(/is-expanded/);

        await expect.poll(() => drawer.evaluate((el) => ({
            height: Math.round(el.getBoundingClientRect().height),
            opacity: Number(getComputedStyle(el).opacity),
            visibility: getComputedStyle(el).visibility,
            animations: el.getAnimations().length
        }))).toMatchObject({
            opacity: 1,
            visibility: "visible",
            animations: 0
        });

        const expandedHeight = await drawer.evaluate((el) => el.getBoundingClientRect().height);
        expect(expandedHeight).toBeGreaterThan(150);

        const afterMediaHeight = (await mediaBox.boundingBox()).height;
        expect(Math.abs(afterMediaHeight - beforeMediaHeight)).toBeLessThanOrEqual(1.5);

        await toggle.click();
        await expect(egoplayCard).not.toHaveClass(/is-expanded/);
        await expect(toggle).toHaveAttribute("aria-expanded", "false");

        await expect.poll(() => drawer.evaluate((el) => ({
            height: Math.round(el.getBoundingClientRect().height),
            opacity: Number(getComputedStyle(el).opacity),
            visibility: getComputedStyle(el).visibility,
            animations: el.getAnimations().length
        }))).toEqual({
            height: 0,
            opacity: 0,
            visibility: "hidden",
            animations: 0
        });
    });

    test("only one publication abstract stays expanded at a time without scroll jumps", async ({ page }) => {
        await page.goto("/");

        const cards = page.locator(".publication-card.is-expandable");
        const firstCard = cards.nth(0);
        const secondCard = cards.nth(1);
        const thesisCard = cards.filter({ hasText: "Leveraging Image Generative Priors for 3D Editing" }).first();

        async function clickToggleAndMeasureDrift(card) {
            await card.evaluate((el) => {
                function getLayoutViewportTop(node) {
                    const transform = getComputedStyle(node).transform;
                    const translateY = transform && transform !== "none" ? new DOMMatrix(transform).m42 : 0;
                    return node.getBoundingClientRect().top - translateY;
                }
                const token = (window.__abstractSampleToken = (window.__abstractSampleToken || 0) + 1);
                window.__abstractClickTop = null;
                window.__abstractMaxDrift = 0;
                window.__getAbstractLayoutTop = getLayoutViewportTop;
                el.addEventListener("click", () => {
                    if (window.__abstractSampleToken !== token) return;
                    const clickTop = getLayoutViewportTop(el);
                    window.__abstractClickTop = clickTop;
                    const start = performance.now();
                    function sample() {
                        if (window.__abstractSampleToken !== token) return;
                        const drift = Math.abs(getLayoutViewportTop(el) - clickTop);
                        if (drift > window.__abstractMaxDrift) window.__abstractMaxDrift = drift;
                        if (performance.now() - start < 380) requestAnimationFrame(sample);
                    }
                    requestAnimationFrame(sample);
                }, { capture: true, once: true });
            });
            await card.locator(".abstract-toggle").click();
        }

        async function scrollCardIntoView(card) {
            await card.evaluate((el) => {
                const docTop = window.scrollY + el.getBoundingClientRect().top;
                window.scrollTo({ top: Math.max(0, docTop - 200), behavior: "instant" });
            });
        }

        // 1. Open first card, then open second card right below it: first collapses smoothly while second stays visually pinned.
        await scrollCardIntoView(firstCard);
        await firstCard.locator(".abstract-toggle").click();
        await expect(firstCard).toHaveClass(/is-expanded/);
        await expect.poll(() => firstCard.locator(".abstract-content").evaluate((el) => el.getAnimations().length)).toBe(0);

        await scrollCardIntoView(secondCard);
        await clickToggleAndMeasureDrift(secondCard);
        await expect(secondCard).toHaveClass(/is-expanded/);
        await expect(firstCard).not.toHaveClass(/is-expanded/);
        await expect(page.locator(".publication-card.is-expanded")).toHaveCount(1);

        // Wait for both collapse and expand animations to settle and verify zero jump across every frame.
        await expect.poll(() => firstCard.locator(".abstract-content").evaluate((el) => Math.round(el.getBoundingClientRect().height))).toBe(0);
        await expect.poll(() => secondCard.locator(".abstract-content").evaluate((el) => el.getAnimations().length)).toBe(0);
        const secondMetrics = await secondCard.evaluate((el) => ({
            finalDrift: Math.abs(window.__getAbstractLayoutTop(el) - window.__abstractClickTop),
            maxDrift: window.__abstractMaxDrift
        }));
        expect(secondMetrics.finalDrift).toBeLessThanOrEqual(1.5);
        expect(secondMetrics.maxDrift).toBeLessThanOrEqual(1.5);

        // 2. Scroll far down so the open second card is off-screen above, then open the PhD thesis abstract: zero jump.
        await scrollCardIntoView(thesisCard);
        const secondBottom = await secondCard.evaluate((el) => el.getBoundingClientRect().bottom);
        expect(secondBottom).toBeLessThanOrEqual(0);

        await clickToggleAndMeasureDrift(thesisCard);
        await expect(thesisCard).toHaveClass(/is-expanded/);
        await expect(secondCard).not.toHaveClass(/is-expanded/);
        await expect(page.locator(".publication-card.is-expanded")).toHaveCount(1);
        await expect(thesisCard.locator(".abstract-content")).toContainText("Novel-view synthesis and 3D scene reconstruction");

        await expect.poll(() => thesisCard.locator(".abstract-content").evaluate((el) => el.getAnimations().length)).toBe(0);
        const thesisMetrics = await thesisCard.evaluate((el) => ({
            finalDrift: Math.abs(window.__getAbstractLayoutTop(el) - window.__abstractClickTop),
            maxDrift: window.__abstractMaxDrift
        }));
        expect(thesisMetrics.finalDrift).toBeLessThanOrEqual(1.5);
        expect(thesisMetrics.maxDrift).toBeLessThanOrEqual(1.5);

        // 3. Opening a card above an open card collapses the lower card without moving the upper card.
        await scrollCardIntoView(firstCard);
        await clickToggleAndMeasureDrift(firstCard);
        await expect(firstCard).toHaveClass(/is-expanded/);
        await expect(thesisCard).not.toHaveClass(/is-expanded/);
        await expect(page.locator(".publication-card.is-expanded")).toHaveCount(1);
        await expect.poll(() => firstCard.locator(".abstract-content").evaluate((el) => el.getAnimations().length)).toBe(0);
        const firstMetrics = await firstCard.evaluate((el) => ({
            finalDrift: Math.abs(window.__getAbstractLayoutTop(el) - window.__abstractClickTop),
            maxDrift: window.__abstractMaxDrift
        }));
        expect(firstMetrics.finalDrift).toBeLessThanOrEqual(1.5);
        expect(firstMetrics.maxDrift).toBeLessThanOrEqual(1.5);
    });

    test("expanding the last publication above footer expands strictly downward without scroll anchoring", async ({ page }) => {
        await page.goto("/");

        const lastCard = page.locator(".publication-card.is-expandable").last();
        await lastCard.evaluate((el) => {
            const docTop = window.scrollY + el.getBoundingClientRect().top;
            window.scrollTo({ top: Math.max(0, docTop - 220), behavior: "instant" });
        });

        const footerTop = await page.locator(".site-footer").evaluate((el) => el.getBoundingClientRect().top);
        const viewportHeight = await page.evaluate(() => window.innerHeight);
        expect(footerTop).toBeLessThan(viewportHeight);

        const bottomBefore = await lastCard.evaluate((el) => el.getBoundingClientRect().bottom);
        await lastCard.evaluate((el) => {
            function getLayoutViewportTop(node) {
                const transform = getComputedStyle(node).transform;
                const translateY = transform && transform !== "none" ? new DOMMatrix(transform).m42 : 0;
                return node.getBoundingClientRect().top - translateY;
            }
            window.__abstractClickTop = null;
            window.__abstractMaxDrift = 0;
            window.__getAbstractLayoutTop = getLayoutViewportTop;
            el.addEventListener("click", () => {
                const clickTop = getLayoutViewportTop(el);
                window.__abstractClickTop = clickTop;
                const start = performance.now();
                function sample() {
                    const drift = Math.abs(getLayoutViewportTop(el) - clickTop);
                    if (drift > window.__abstractMaxDrift) window.__abstractMaxDrift = drift;
                    if (performance.now() - start < 380) requestAnimationFrame(sample);
                }
                requestAnimationFrame(sample);
            }, { capture: true, once: true });
        });

        await lastCard.locator(".abstract-toggle").click();
        await expect(lastCard).toHaveClass(/is-expanded/);
        await expect.poll(() => lastCard.locator(".abstract-content").evaluate((el) => el.getAnimations().length)).toBe(0);

        const lastMetrics = await lastCard.evaluate((el) => ({
            finalDrift: Math.abs(window.__getAbstractLayoutTop(el) - window.__abstractClickTop),
            maxDrift: window.__abstractMaxDrift,
            bottomAfter: el.getBoundingClientRect().bottom
        }));
        expect(lastMetrics.finalDrift).toBeLessThanOrEqual(1.5);
        expect(lastMetrics.maxDrift).toBeLessThanOrEqual(1.5);
        expect(lastMetrics.bottomAfter - bottomBefore).toBeGreaterThan(80);
    });

    test("lazy-loaded preview videos attach AV1 first with H.264 fallback", async ({ page }) => {
        await page.goto("/");

        const firstVideo = page.locator("#publications-container video").first();
        await firstVideo.scrollIntoViewIfNeeded();
        await expect(firstVideo).not.toHaveClass(/lazy-video/);

        const sources = await firstVideo.locator("source").evaluateAll((elements) =>
            elements.map((el) => ({ src: el.getAttribute("src"), type: el.getAttribute("type") }))
        );

        expect(sources).toHaveLength(2);
        expect(sources[0].src).toMatch(/^\/media\/paper_videos\/av1\/.+\.mp4$/);
        expect(sources[0].type).toContain("av01");
        expect(sources[1].src).toMatch(/^\/media\/paper_videos\/web_optimized\/.+\.mp4$/);
        expect(sources[1].type).toBe("video/mp4");
    });

    test("mobile search pill expands smoothly on focus and blurs when keyboard closes or Enter is pressed", async ({ page, viewport }) => {
        test.skip(!viewport || viewport.width > 600, "Mobile-only layout test");

        await page.goto("/");
        const searchInput = page.locator("#publicationSearch");
        await searchInput.scrollIntoViewIfNeeded();
        await searchInput.click();

        await expect(page.locator("body")).toHaveClass(/search-mobile-expanded/);
        await expect.poll(async () => {
            const box = await page.locator("#search-field").boundingBox();
            return box ? box.width : 0;
        }).toBeGreaterThan(viewport.width - 48);

        await searchInput.fill("cvpr");
        await searchInput.press("Enter");
        await expect(searchInput).not.toBeFocused();
        await expect(page.locator("body")).not.toHaveClass(/search-mobile-expanded/);

        // Tapping the inline clear button while browsing results clears the filter without reopening the keyboard.
        await page.locator("#publication-search-clear-inline").click();
        await expect(searchInput).toHaveValue("");
        await expect(searchInput).not.toBeFocused();
        await expect(page.locator("body")).not.toHaveClass(/search-mobile-expanded/);

        // Tapping the inline clear button while actively typing keeps the input focused for a new query.
        await searchInput.click();
        await expect(searchInput).toBeFocused();
        await expect(page.locator("body")).toHaveClass(/search-mobile-expanded/);
        await searchInput.fill("cosmos");
        await page.locator("#publication-search-clear-inline").click();
        await expect(searchInput).toHaveValue("");
        await expect(searchInput).toBeFocused();
        await expect(page.locator("body")).toHaveClass(/search-mobile-expanded/);

        // Tapping the empty-state "Clear search" button after dismissing the keyboard restores results without reopening it.
        await searchInput.fill("zzzz-no-publication-match");
        await searchInput.press("Enter");
        await expect(page.locator("#publication-empty")).toBeVisible();
        await expect(searchInput).not.toBeFocused();
        await page.locator("#publication-search-clear").click();
        await expect(searchInput).toHaveValue("");
        await expect(searchInput).not.toBeFocused();
        await expect(page.locator("#publication-empty")).toBeHidden();

        await searchInput.click();
        await expect(searchInput).toBeFocused();
        await expect(page.locator("body")).toHaveClass(/search-mobile-expanded/);
        await expect(page.locator("#search-dock")).toHaveClass(/is-fixed/);

        // Simulate iOS Safari / Chrome on iOS panning the visual viewport when the keyboard & URL bar appear.
        const panResult = await page.evaluate(() => {
            const dock = document.getElementById("search-dock");
            const baseTop = parseFloat(getComputedStyle(dock).top);
            const vv = window.visualViewport;
            const origOffsetTop = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(vv), "offsetTop");
            const origPageTop = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(vv), "pageTop");
            Object.defineProperty(vv, "offsetTop", { configurable: true, get: () => 56 });
            Object.defineProperty(vv, "pageTop", { configurable: true, get: () => window.scrollY + 84 });
            vv.dispatchEvent(new Event("scroll"));
            return new Promise((resolve) => {
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        const pannedTop = parseFloat(getComputedStyle(dock).top);
                        const vvVar = dock.style.getPropertyValue("--vv-offset-top");
                        if (origOffsetTop) Object.defineProperty(vv, "offsetTop", origOffsetTop);
                        else delete vv.offsetTop;
                        if (origPageTop) Object.defineProperty(vv, "pageTop", origPageTop);
                        else delete vv.pageTop;
                        vv.dispatchEvent(new Event("scroll"));
                        resolve({ baseTop, pannedTop, vvVar });
                    });
                });
            });
        });
        expect(panResult.vvVar).toBe("84px");
        expect(Math.round(panResult.pannedTop - panResult.baseTop)).toBe(84);

        await page.setViewportSize({ width: viewport.width, height: viewport.height - 300 });
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await expect(searchInput).toBeFocused();

        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await expect(searchInput).not.toBeFocused();
        await expect(page.locator("body")).not.toHaveClass(/search-mobile-expanded/);
        await expect.poll(async () => page.locator("#search-dock").evaluate((el) => el.style.getPropertyValue("--vv-offset-top"))).toBe("0px");
    });

    test("prefers-reduced-motion shows video controls and filters without animations", async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.goto("/");

        const firstVideo = page.locator("#publications-container video").first();
        await firstVideo.scrollIntoViewIfNeeded();
        await expect(firstVideo).toHaveAttribute("controls", "");

        await page.locator("#publicationSearch").fill("cosmos");
        await expect(page.locator("#publications-container > article:not([hidden])").first()).toContainText("Cosmos");
    });

    test("respects Save-Data by keeping WebP posters without auto-attaching video streams", async ({ page }) => {
        await page.addInitScript(() => {
            Object.defineProperty(navigator, "connection", {
                configurable: true,
                value: { saveData: true, effectiveType: "4g" }
            });
        });

        await page.goto("/");

        const firstVideo = page.locator("#publications-container video").first();
        await firstVideo.scrollIntoViewIfNeeded();
        await expect(firstVideo).toHaveClass(/lazy-video/);
        await expect(firstVideo.locator("source")).toHaveCount(0);
        await expect(firstVideo).toHaveAttribute("poster", /\/media\/paper_posters\/.+\.webp$/);
    });

    test("serves valid GEO/SEO discovery files, linked JSON-LD graph, social card, and 404 page", async ({ page, request }) => {
        await page.goto("/");

        const seoMeta = await page.evaluate(() => {
            const jsonLd = document.querySelector('script[type="application/ld+json"]')?.textContent || "";
            const parsed = jsonLd ? JSON.parse(jsonLd) : null;
            const graph = Array.isArray(parsed?.["@graph"]) ? parsed["@graph"] : [];
            return {
                ogImage: document.querySelector('meta[property="og:image"]')?.getAttribute("content"),
                twitterCard: document.querySelector('meta[name="twitter:card"]')?.getAttribute("content"),
                articleCount: graph.filter((node) => node["@type"] === "ScholarlyArticle").length,
                hasSearchAction: graph.some((node) => node["@type"] === "WebSite" && node.potentialAction?.["@type"] === "SearchAction")
            };
        });

        expect(seoMeta.ogImage).toBe("https://ashmrz.github.io/media/og-card.png");
        expect(seoMeta.twitterCard).toBe("summary_large_image");
        expect(seoMeta.articleCount).toBe(papersData.length);
        expect(seoMeta.hasSearchAction).toBe(true);

        const [llmsRes, robotsRes, sitemapRes, notFoundRes] = await Promise.all([
            request.get("/llms.txt"),
            request.get("/robots.txt"),
            request.get("/sitemap.xml"),
            request.get("/404.html")
        ]);

        expect(llmsRes.ok()).toBe(true);
        expect(await llmsRes.text()).toContain(`## Publications (${papersData.length})`);
        expect(robotsRes.ok()).toBe(true);
        expect(await robotsRes.text()).toContain("Sitemap: https://ashmrz.github.io/sitemap.xml");
        expect(sitemapRes.ok()).toBe(true);
        expect(await sitemapRes.text()).toContain("<loc>https://ashmrz.github.io/</loc>");
        expect(notFoundRes.ok()).toBe(true);
        expect(await notFoundRes.text()).toContain("Page not found");
    });

    test("renders asymmetric bento hero on desktop, stacked on mobile, with pointer-tracking specular rim", async ({ page, isMobile }) => {
        await page.goto("/");

        const geometry = await page.evaluate(() => {
            const profile = document.querySelector(".profile-card")?.getBoundingClientRect();
            const research = document.querySelector(".research-card")?.getBoundingClientRect();
            const portrait = document.querySelector(".profile-image")?.getBoundingClientRect();
            const nav = document.getElementById("nav-current")?.getBoundingClientRect();
            const eduCards = Array.from(document.querySelectorAll(".education-card")).map((card) => card.getBoundingClientRect());
            return { profile, research, portrait, nav, eduCards };
        });

        expect(geometry.profile).toBeTruthy();
        expect(geometry.research).toBeTruthy();
        expect(geometry.portrait).toBeTruthy();
        expect(geometry.nav).toBeTruthy();
        expect(geometry.eduCards).toHaveLength(2);

        if (isMobile) {
            // Mobile: merged hero card fits cleanly above the fold and education cards stack.
            expect(Math.abs(geometry.research.top - geometry.profile.bottom)).toBeLessThanOrEqual(1);
            expect(geometry.eduCards[1].top).toBeGreaterThanOrEqual(geometry.eduCards[0].bottom);
            const heroGridBottom = await page.locator(".hero-grid").evaluate((el) => el.getBoundingClientRect().bottom);
            const viewportHeight = await page.evaluate(() => window.innerHeight);
            expect(heroGridBottom).toBeLessThanOrEqual(viewportHeight);
            const merged = await page.evaluate(() => {
                const profileStyle = getComputedStyle(document.querySelector(".profile-card"));
                const researchStyle = getComputedStyle(document.querySelector(".research-card"));
                const gridStyle = getComputedStyle(document.querySelector(".hero-grid"));
                return {
                    profileShadow: profileStyle.boxShadow,
                    researchShadow: researchStyle.boxShadow,
                    gridShadow: gridStyle.boxShadow
                };
            });
            expect(merged.profileShadow).toBe("none");
            expect(merged.researchShadow).toBe("none");
            expect(merged.gridShadow).not.toBe("none");
            return;
        }

        // Desktop: side-by-side equal-height bento cards, side-by-side education cards, and clear nav separation.
        expect(Math.abs(geometry.profile.top - geometry.research.top)).toBeLessThanOrEqual(2);
        expect(Math.abs(geometry.profile.height - geometry.research.height)).toBeLessThanOrEqual(2);
        expect(geometry.research.left).toBeGreaterThanOrEqual(geometry.profile.right);
        expect(geometry.profile.top).toBeGreaterThanOrEqual(geometry.nav.bottom + 4);
        expect(Math.abs(geometry.eduCards[0].top - geometry.eduCards[1].top)).toBeLessThanOrEqual(2);
        expect(geometry.eduCards[1].left).toBeGreaterThanOrEqual(geometry.eduCards[0].right);

        const researchCard = page.locator(".research-card");
        await researchCard.hover({ position: { x: 80, y: 40 } });

        await expect(researchCard).toHaveClass(/is-specular-active/);
        const coords = await researchCard.evaluate((el) => ({
            x: el.style.getPropertyValue("--specular-x"),
            y: el.style.getPropertyValue("--specular-y")
        }));
        expect(coords.x).toMatch(/^\d+px$/);
        expect(coords.y).toMatch(/^\d+px$/);

        await page.locator("#nav-current").hover();
        await expect(researchCard).not.toHaveClass(/is-specular-active/);
    });

    test("hover states strictly distinguish interactive affordances from static content surfaces", async ({ page, isMobile }) => {
        test.skip(isMobile, "Pointer hover interactions only apply to fine-pointer desktop devices");

        await page.goto("/");

        // Floating nav pill illuminates in place without vertical bounce, and active nav row keeps accent tint on hover.
        const navCurrent = page.locator("#nav-current");
        await navCurrent.hover();
        expect(await navCurrent.evaluate((el) => getComputedStyle(el).transform)).toBe("none");

        await navCurrent.click();
        const activeNavItem = page.locator("#nav-list .nav-item.is-active").first();
        await activeNavItem.hover();
        const activeHoverBg = await activeNavItem.evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(activeHoverBg).toContain("0, 102, 204");
        await page.keyboard.press("Escape");

        // Non-interactive portrait, experience items, and education cards stay geometrically calm on hover.
        const portrait = page.locator(".profile-image");
        await portrait.hover();
        expect(await portrait.evaluate((el) => getComputedStyle(el).transform)).toBe("none");

        const timelineItem = page.locator(".timeline-item").last();
        await timelineItem.scrollIntoViewIfNeeded();
        await timelineItem.hover();
        expect(await timelineItem.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
        expect(await timelineItem.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe("0px");
        expect(await timelineItem.locator(".experience-logo-container").evaluate((el) => getComputedStyle(el).transform)).toBe("none");

        const educationCard = page.locator(".education-card").first();
        await educationCard.scrollIntoViewIfNeeded();
        await educationCard.hover();
        expect(await educationCard.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
        expect(await educationCard.locator(".education-logo-container").evaluate((el) => getComputedStyle(el).transform)).toBe("none");

        // Expandable publication card lifts gently on hover without zooming media.
        const expandableCard = page.locator(".publication-card.is-expandable").first();
        await expandableCard.scrollIntoViewIfNeeded();
        await expandableCard.locator(".publication-title").hover();
        await expect.poll(() => expandableCard.evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");
        expect(await expandableCard.locator(".video-media, .image-media").first().evaluate((el) => getComputedStyle(el).transform)).toBe("none");

        const mediaBox = expandableCard.locator(".publication-media");
        await mediaBox.hover();
        expect(await expandableCard.locator(".video-media, .image-media").first().evaluate((el) => getComputedStyle(el).transform)).toBe("none");

        // Non-expandable publication card (no abstract) does not lift as a clickable card on body hover.
        const staticPublication = page.locator(".publication-card:not(.is-expandable)").first();
        if (await staticPublication.count() > 0) {
            await staticPublication.scrollIntoViewIfNeeded();
            await staticPublication.locator(".publication-title").hover();
            expect(await staticPublication.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
        } else {
            const simulatedStaticCard = page.locator(".publication-card").nth(1);
            await simulatedStaticCard.evaluate((el) => el.classList.remove("is-expandable"));
            await simulatedStaticCard.scrollIntoViewIfNeeded();
            await simulatedStaticCard.locator(".publication-title").hover();
            expect(await simulatedStaticCard.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
        }
    });

    test("top atmospheric edge fade activates smoothly only in publications and Spotlight search provides suggestions, synonyms, snippets, and recovery", async ({ page, isMobile }) => {
        await page.goto("/");

        // Top scroll-edge effect stays completely inactive at Home and Experience.
        const topEdgeFade = page.locator(".top-edge-fade");
        await expect(topEdgeFade).not.toHaveClass(/is-active/);
        await page.locator("#experience").scrollIntoViewIfNeeded();
        await expect(topEdgeFade).not.toHaveClass(/is-active/);

        // Scrolling publication cards beneath the top chrome progressively activates the soft edge effect,
        // promotes the search dock to fixed at the exact same top coordinate as #nav-current (preventing
        // mobile Chrome's dynamic URL bar from overlapping it on upward scroll), and keeps the heading visible.
        const searchInput = page.locator("#publicationSearch");
        const suggestions = page.locator("#search-suggestions");
        await page.locator(".publication-card").nth(2).scrollIntoViewIfNeeded();
        await expect(topEdgeFade).toHaveClass(/is-active/);
        await expect.poll(() => topEdgeFade.evaluate((el) => parseFloat(getComputedStyle(el).opacity))).toBeGreaterThan(0.9);
        await expect(page.locator(".publications-header")).toHaveCSS("opacity", "1");
        const dockedAlignment = await page.evaluate(() => {
            const dock = document.getElementById("search-dock");
            const nav = document.getElementById("nav-current");
            return {
                isFixed: dock.classList.contains("is-fixed"),
                position: getComputedStyle(dock).position,
                topDelta: Math.abs(dock.getBoundingClientRect().top - nav.getBoundingClientRect().top)
            };
        });
        expect(dockedAlignment.isFixed).toBe(true);
        expect(dockedAlignment.position).toBe("fixed");
        expect(dockedAlignment.topDelta).toBeLessThanOrEqual(1);

        // Focusing an empty search bar stays clean and serene without Explore or Recent tags.
        await searchInput.scrollIntoViewIfNeeded();
        await searchInput.click();
        await expect(suggestions).toBeHidden();
        await expect(searchInput).toHaveAttribute("aria-expanded", "false");

        // Typing morphs the single continuous Spotlight glass capsule downward without changing width
        // or corner curvature, showing clean Suggestions, Top Hits, and desktop ghost completion.
        const closedBox = await page.locator("#search-field").boundingBox();
        await searchInput.fill("gauss");
        await expect(page.locator("#search-field")).toHaveClass(/is-open/);
        await expect(suggestions).toBeVisible();
        await expect(searchInput).toHaveAttribute("aria-expanded", "true");
        await expect(suggestions.locator(".search-option--query")).not.toHaveCount(0);
        await expect(suggestions.locator(".search-option--paper")).not.toHaveCount(0);

        const openGeometry = await page.locator("#search-field").evaluate((el) => {
            const rect = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            const list = document.getElementById("search-suggestions");
            return {
                width: rect.width,
                tl: cs.borderTopLeftRadius,
                tr: cs.borderTopRightRadius,
                bl: cs.borderBottomLeftRadius,
                br: cs.borderBottomRightRadius,
                hasOverflowScrollbar: list.scrollHeight > list.clientHeight
            };
        });
        if (!isMobile) {
            expect(Math.abs(openGeometry.width - closedBox.width)).toBeLessThanOrEqual(1);
        }
        expect(openGeometry.hasOverflowScrollbar).toBe(false);
        expect(openGeometry.tl).toBe(openGeometry.tr);
        expect(openGeometry.tl).toBe(openGeometry.bl);
        expect(openGeometry.tl).toBe(openGeometry.br);

        // Repeatedly typing and clearing queries of varying result counts keeps the search bar pinned at top.
        const expectedStickyTop = isMobile ? 16 : 24;
        for (const query of ["egoplay", "", "zzzzzz", ""]) {
            await searchInput.fill(query);
            await expect.poll(async () => {
                const top = await page.locator("#search-field").evaluate((el) => el.getBoundingClientRect().top);
                return Math.abs(top - expectedStickyTop);
            }).toBeLessThanOrEqual(2);
        }

        await searchInput.fill("gauss");
        await expect(suggestions).toBeVisible();

        if (!isMobile) {
            await expect(page.locator("#search-ghost .search-ghost-suffix")).not.toBeEmpty();
            await page.keyboard.press("Tab");
            await expect(searchInput).toHaveValue(/gaussian/i);
        }

        // High-signal query suggestions avoid abstract filler noise (for example "cos" suggests Cosmos, not "cost").
        await searchInput.fill("cos");
        const cosQueries = await suggestions.locator(".search-option--query").allTextContents();
        expect(cosQueries.some((text) => /^cosmos$/i.test(text.trim()))).toBe(true);
        expect(cosQueries.some((text) => /^cost$/i.test(text.trim()))).toBe(false);

        // Domain shorthand synonym ("3dgs") matches Gaussian Splatting papers.
        await searchInput.fill("3dgs");
        await searchInput.press("Enter");
        await expect(suggestions).toBeHidden();
        await expect(page.locator("#publications-container > article:not([hidden])").first()).toContainText(/Gaussian/i);

        // Abstract-only match shows a highlighted context snippet on the collapsed card.
        await searchInput.click();
        await searchInput.fill("ego4d");
        await searchInput.press("Enter");
        const egoplayCard = page.locator(".publication-card", { hasText: "EgoPlay" }).first();
        await expect(egoplayCard.locator(".search-match-snippet mark")).toContainText(/Ego4D/i);

        // Clicking a Top Hit paper from Spotlight suggestions expands its abstract.
        await searchInput.click();
        await searchInput.fill("egoplay");
        await expect(suggestions.locator(".search-option--paper").first()).toBeVisible();
        await suggestions.locator(".search-option--paper").first().click();
        await expect(suggestions).toBeHidden();
        await expect(egoplayCard).toHaveClass(/is-expanded/);

        // Zero-result typo offers recovery chips that restore matching publications.
        await searchInput.click();
        await searchInput.fill("gausiannn");
        await searchInput.press("Enter");
        await expect(page.locator("#publication-empty")).toBeVisible();
        const recoveryChip = page.locator("#publication-empty-suggestions .search-chip").first();
        await expect(recoveryChip).toBeVisible();
        await recoveryChip.click();
        await expect(page.locator("#publication-empty")).toBeHidden();
        await expect.poll(() => page.locator("#publications-container > article:not([hidden])").count()).toBeGreaterThan(0);
    });

    test("stable paper deep-links scroll cleanly below search and expand the target abstract", async ({ page }) => {
        // 1. Direct deep-link arrival at /#3dgut
        await page.goto("/#3dgut");

        const targetCard = page.locator('[id="3dgut"]');
        await expect(targetCard).toBeVisible();
        await expect(targetCard).toHaveClass(/is-expanded/);
        await expect(page.locator(".publication-card.is-expanded")).toHaveCount(1);

        // Card lands cleanly below the docked search pill without clipping under it.
        await expect.poll(async () => {
            const [cardBox, dockBox] = await Promise.all([
                targetCard.boundingBox(),
                page.locator("#search-dock").boundingBox()
            ]);
            return cardBox && dockBox ? cardBox.y - (dockBox.y + dockBox.height) : -1;
        }).toBeGreaterThanOrEqual(8);

        // Key stable slugs exist both in DOM and JSON-LD ScholarlyArticle @ids.
        for (const slug of ["cosmos-3", "3dgut", "spin-nerf", "phd-thesis"]) {
            await expect(page.locator(`article.publication-card[id="${slug}"]`)).toHaveCount(1);
        }
        const jsonLdArticleIds = await page.locator('script[type="application/ld+json"]').evaluate((el) => {
            const graph = JSON.parse(el.textContent || "{}")["@graph"] || [];
            return graph.filter((node) => node["@type"] === "ScholarlyArticle").map((node) => node["@id"]);
        });
        expect(jsonLdArticleIds).toContain("https://ashmrz.github.io/#cosmos-3");
        expect(jsonLdArticleIds).toContain("https://ashmrz.github.io/#3dgut");
        expect(jsonLdArticleIds).toContain("https://ashmrz.github.io/#spin-nerf");
        expect(jsonLdArticleIds).toContain("https://ashmrz.github.io/#phd-thesis");

        // 2. Hash navigation clears an active search filter if needed and expands only the target paper.
        const searchInput = page.locator("#publicationSearch");
        await searchInput.fill("cosmos");
        await expect(page.locator("#phd-thesis")).toBeHidden();

        await page.evaluate(() => {
            window.location.hash = "#phd-thesis";
        });

        const thesisCard = page.locator("#phd-thesis");
        await expect(thesisCard).toBeVisible();
        await expect(thesisCard).toHaveClass(/is-expanded/);
        await expect(page.locator(".publication-card.is-expanded")).toHaveCount(1);
        await expect(searchInput).toHaveValue("");
    });

    test("clickable co-authors filter exact collaborations, unify name variants, and toggle off cleanly", async ({ page }) => {
        await page.goto("/");

        const searchInput = page.locator("#publicationSearch");

        // Ashkan Mirzaei remains emphasized text rather than a self-filter link.
        await expect(page.locator('a.author-filter[data-author-filter="Ashkan Mirzaei"]')).toHaveCount(0);

        // 1. Clicking "Huan Ling" matches only exact collaborations (no fuzzy false positive on DELTAv2) without toggling the abstract.
        const l4gmCard = page.locator('[id="l4gm"]');
        await l4gmCard.scrollIntoViewIfNeeded();
        const huanLingLink = l4gmCard.locator('a.author-filter[data-author-filter="Huan Ling"]');
        await expect(huanLingLink).toHaveAttribute("href", "/?q=Huan+Ling");
        await expect(huanLingLink).toHaveAttribute("title", "Filter by Huan Ling (2 papers)");
        await huanLingLink.click();

        await expect(searchInput).toHaveValue("Huan Ling");
        await expect(page).toHaveURL(/\?q=Huan\+Ling$/);
        await expect(page.locator("#publications-container > article:not([hidden])")).toHaveCount(2);
        await expect(page.locator('[id="bullet-timer"]')).toBeVisible();
        await expect(l4gmCard).toBeVisible();
        await expect(page.locator('[id="deltav2"]')).toBeHidden();
        await expect(l4gmCard).not.toHaveClass(/is-expanded/);
        await expect(huanLingLink).toHaveClass(/is-active/);
        await expect(huanLingLink).toHaveAttribute("aria-current", "true");

        // 2. Clicking the active co-author name again clears the filter cleanly.
        await huanLingLink.click();
        await expect(searchInput).toHaveValue("");
        await expect(page).not.toHaveURL(/[?&]q=/);
        await expect(page.locator("#publications-container > article:not([hidden])")).toHaveCount(papersData.length);
        await expect(huanLingLink).not.toHaveClass(/is-active/);
        await expect(huanLingLink).not.toHaveAttribute("aria-current");

        // 3. Name variants (Gordon Guocheng Qian / Guocheng Gordon Qian / Guocheng Qian) unify cleanly across all 3 papers.
        const egoplayCard = page.locator('[id="egoplay"]');
        await egoplayCard.scrollIntoViewIfNeeded();
        await egoplayCard.locator('a.author-filter[data-author-filter="Guocheng Qian"]').click();

        await expect(searchInput).toHaveValue("Guocheng Qian");
        await expect(page.locator("#publications-container > article:not([hidden])")).toHaveCount(3);
        await expect(page.locator('[id="egoplay"]')).toBeVisible();
        await expect(page.locator('[id="easyv2v"]')).toBeVisible();
        await expect(page.locator('[id="deltav2"]')).toBeVisible();
        await expect(page.locator('a.author-filter.is-active[data-author-filter="Guocheng Qian"]')).toHaveCount(3);

        // 4. Team credit ("NVIDIA Cosmos Team") is also clickable while Ashkan remains bold inside the parenthetical.
        await page.locator("#publication-search-clear-inline").click();
        const cosmos3Card = page.locator('[id="cosmos-3"]');
        await cosmos3Card.scrollIntoViewIfNeeded();
        await cosmos3Card.locator('a.author-filter[data-author-filter="NVIDIA Cosmos Team"]').click();
        await expect(page.locator("#publications-container > article:not([hidden])")).toHaveCount(2);
    });

    test("gallery displays muted looping videos in a horizontally scrollable strip without fullscreen lightbox", async ({ page }) => {
        await page.goto("/");

        const section = page.locator("#gallery");
        await section.scrollIntoViewIfNeeded();
        await expect(page.locator(".gallery-item")).toHaveCount(galleryData.length);
        await expect(page.locator("#media-lightbox")).toHaveCount(0);
        await expect(page.locator("[data-lightbox-trigger]")).toHaveCount(0);

        const firstVideo = page.locator("#gallery-feed video").first();
        await expect(firstVideo).not.toHaveClass(/lazy-video/);
        const videoProps = await firstVideo.evaluate((el) => ({
            muted: el.muted,
            loop: el.loop,
            playsInline: el.playsInline,
            sources: Array.from(el.querySelectorAll("source")).map((source) => ({
                src: source.getAttribute("src"),
                type: source.getAttribute("type")
            }))
        }));
        expect(videoProps.muted).toBe(true);
        expect(videoProps.loop).toBe(true);
        expect(videoProps.playsInline).toBe(true);
        expect(videoProps.sources[0].src).toMatch(/^\/media\/gallery\/av1\/.+\.mp4$/);
        expect(videoProps.sources[1].src).toMatch(/^\/media\/gallery\/web_optimized\/.+\.mp4$/);

        const scroller = page.locator("#gallery-scroll");
        const layoutMetrics = await page.evaluate(() => {
            const sectionRect = document.getElementById("gallery").getBoundingClientRect();
            const titleRect = document.querySelector("#gallery .section-title").getBoundingClientRect();
            const firstItemRect = document.querySelector(".gallery-item").getBoundingClientRect();
            const shell = document.getElementById("gallery-shell");
            const shellRect = shell.getBoundingClientRect();
            const shellStyle = getComputedStyle(shell);
            const expectedGap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--space-card-gap")) * 16;
            const gapBetween = (selector, axis = "x") => {
                const els = document.querySelectorAll(selector);
                if (els.length < 2) return null;
                const a = els[0].getBoundingClientRect();
                const b = els[1].getBoundingClientRect();
                return axis === "x" ? b.left - a.right : b.top - a.bottom;
            };
            const eduCards = document.querySelectorAll(".education-card");
            const eduStacked = eduCards.length >= 2
                && eduCards[1].getBoundingClientRect().top >= eduCards[0].getBoundingClientRect().bottom - 1;

            return {
                titleToFirstItemDrift: Math.abs(firstItemRect.left - titleRect.left),
                shellLeftDrift: Math.abs(shellRect.left - sectionRect.left),
                shellRightDrift: Math.abs(shellRect.right - sectionRect.right),
                shellMaskImage: shellStyle.maskImage,
                expectedGap,
                heroGap: window.innerWidth > 900
                    ? document.querySelector(".research-card").getBoundingClientRect().left
                        - document.querySelector(".profile-card").getBoundingClientRect().right
                    : null,
                expGap: gapBetween(".timeline-item", "x"),
                eduGap: gapBetween(".education-card", eduStacked ? "y" : "x"),
                pubGap: gapBetween(".publication-card", "y"),
                galGap: gapBetween(".gallery-item", "x")
            };
        });
        expect(layoutMetrics.titleToFirstItemDrift).toBeLessThanOrEqual(1);
        expect(layoutMetrics.shellLeftDrift).toBeLessThanOrEqual(1);
        expect(layoutMetrics.shellRightDrift).toBeLessThanOrEqual(1);
        expect(layoutMetrics.shellMaskImage).toBe("none");
        expect(Math.abs(layoutMetrics.expGap - layoutMetrics.expectedGap)).toBeLessThanOrEqual(1);
        expect(Math.abs(layoutMetrics.eduGap - layoutMetrics.expectedGap)).toBeLessThanOrEqual(1);
        expect(Math.abs(layoutMetrics.pubGap - layoutMetrics.expectedGap)).toBeLessThanOrEqual(1);
        expect(Math.abs(layoutMetrics.galGap - layoutMetrics.expectedGap)).toBeLessThanOrEqual(1);
        if (layoutMetrics.heroGap !== null) {
            expect(Math.abs(layoutMetrics.heroGap - layoutMetrics.expectedGap)).toBeLessThanOrEqual(1);
        }

        const overflow = await scroller.evaluate((el) => el.scrollWidth - el.clientWidth);
        if (overflow > 4) {
            const nextButton = page.locator('#gallery-controls button[data-scroll="1"]');
            await expect(nextButton).toBeVisible();
            await nextButton.click();
            await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
            await expect(page.locator("#gallery-shell")).toHaveClass(/can-scroll-left/);
        }

        // Simulating mobile browser URL bar show/hide (viewport height change at constant width) must not resize gallery videos.
        const currentViewport = page.viewportSize();
        if (currentViewport && currentViewport.width <= 768) {
            const measureGallery = () => page.evaluate(() => ({
                mediaHeights: Array.from(document.querySelectorAll(".gallery-media")).map((el) => Math.round(el.getBoundingClientRect().height)),
                sectionHeight: Math.round(document.getElementById("gallery").getBoundingClientRect().height)
            }));
            const before = await measureGallery();
            await page.setViewportSize({ width: currentViewport.width, height: Math.max(480, currentViewport.height - 140) });
            const shrunk = await measureGallery();
            await page.setViewportSize(currentViewport);
            const restored = await measureGallery();

            expect(shrunk).toEqual(before);
            expect(restored).toEqual(before);
        }
    });

    test("passes automated WCAG 2.1/2.2 AA accessibility checks across page, nav popover, and search suggestions", async ({ page }) => {
        await page.goto("/");
        await page.waitForLoadState("networkidle");

        const initialAudit = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze();
        expect(initialAudit.violations).toEqual([]);

        await page.locator("#nav-current").click();
        await expect(page.locator("#nav-list")).toBeVisible();
        const popoverAudit = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze();
        expect(popoverAudit.violations).toEqual([]);
        await page.keyboard.press("Escape");

        const searchInput = page.locator("#publicationSearch");
        await searchInput.scrollIntoViewIfNeeded();
        await searchInput.click();
        await searchInput.fill("cosmos");
        await expect(page.locator("#search-suggestions")).toBeVisible();
        const searchAudit = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze();
        expect(searchAudit.violations).toEqual([]);
        await page.locator("#publication-search-clear-inline").click();
        await searchInput.blur();
    });
});
