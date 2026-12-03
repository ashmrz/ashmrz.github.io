import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const papersData = JSON.parse(await readFile(path.join(repositoryRoot, "content/papers.json"), "utf8")).papers;
const experienceData = JSON.parse(await readFile(path.join(repositoryRoot, "content/experience.json"), "utf8")).experience;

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
        await expect(visibleCards).toHaveCount(27);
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

        const abstractLinks = firstCard.locator(".abstract-content a");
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
            label: getComputedStyle(card.querySelector(".media-composite-label-cell span")).backdropFilter,
            hint: getComputedStyle(card.querySelector(".media-expand-hint")).backdropFilter
        }));
        expect(backdropFilters).toEqual({
            card: "none",
            label: "none",
            hint: "none"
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

    test("media lightbox opens for 2x2 video and static figure, and dismisses via Escape or close button", async ({ page }) => {
        await page.goto("/");

        const labeledTrigger = page.locator("[data-lightbox-trigger]:has(.media-composite-label-grid)").first();
        await labeledTrigger.scrollIntoViewIfNeeded();
        const parentCard = labeledTrigger.locator("xpath=ancestor::article[contains(@class, 'publication-card')]");

        await labeledTrigger.click();

        const dialog = page.locator("#media-lightbox");
        await expect(dialog).toHaveAttribute("open", "");
        await expect(parentCard).not.toHaveClass(/is-expanded/);
        await expect(dialog.locator("video.lightbox-video")).toHaveAttribute("controls", "");
        await expect(dialog.locator(".media-composite-label-cell")).toHaveCount(4);
        await expect(dialog.locator("#lightbox-title")).not.toBeEmpty();

        const modalSources = await dialog.locator("video.lightbox-video source").count();
        expect(modalSources).toBeGreaterThanOrEqual(2);

        // Next/previous navigation steps cleanly through visible previews via buttons and arrow keys.
        const initialTitle = await dialog.locator("#lightbox-title").textContent();
        await expect(dialog.locator("#lightbox-next")).toBeVisible();
        await dialog.locator("#lightbox-next").click();
        await expect(dialog.locator("#lightbox-title")).not.toHaveText(initialTitle);
        await page.keyboard.press("ArrowLeft");
        await expect(dialog.locator("#lightbox-title")).toHaveText(initialTitle);

        await page.keyboard.press("Escape");
        await expect(dialog).not.toHaveAttribute("open", "");
        await expect(dialog.locator("#lightbox-stage > *")).toHaveCount(0);

        const imageTrigger = page.locator("[data-lightbox-trigger]:has(img.image-media)").first();
        await imageTrigger.scrollIntoViewIfNeeded();
        await imageTrigger.click();

        await expect(dialog).toHaveAttribute("open", "");
        await expect(dialog.locator("img.lightbox-image")).toBeVisible();

        await dialog.locator("#lightbox-close").click();
        await expect(dialog).not.toHaveAttribute("open", "");
    });

    test("media lightbox falls back cleanly when View Transitions stall", async ({ page }) => {
        const pageErrors = [];
        page.on("pageerror", (error) => pageErrors.push(error.message));

        await page.addInitScript(() => {
            document.startViewTransition = () => {
                let rejectReady;
                let resolveFinished;
                const ready = new Promise((_, reject) => {
                    rejectReady = reject;
                });
                const finished = new Promise((resolve) => {
                    resolveFinished = resolve;
                });
                return {
                    ready,
                    updateCallbackDone: finished,
                    finished,
                    skipTransition() {
                        rejectReady(new DOMException("Skipped", "AbortError"));
                        resolveFinished();
                    }
                };
            };
        });

        await page.goto("/");

        const trigger = page.locator("[data-lightbox-trigger]:has(img.image-media)").first();
        await trigger.scrollIntoViewIfNeeded();
        await trigger.click();

        const dialog = page.locator("#media-lightbox");
        await expect(dialog).toHaveAttribute("open", "");
        await expect(dialog).not.toHaveClass(/is-view-transitioning/);
        await expect(page.locator("#lightbox-stage")).toHaveJSProperty("style.viewTransitionName", "");

        await page.keyboard.press("Escape");
        await expect(dialog).not.toHaveAttribute("open", "");
        expect(pageErrors).toEqual([]);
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

        await searchInput.click();
        await expect(searchInput).toBeFocused();
        await expect(page.locator("body")).toHaveClass(/search-mobile-expanded/);

        await page.setViewportSize({ width: viewport.width, height: viewport.height - 300 });
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await expect(searchInput).toBeFocused();

        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await expect(searchInput).not.toBeFocused();
        await expect(page.locator("body")).not.toHaveClass(/search-mobile-expanded/);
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
            // Mobile: merged hero card and stacked education cards.
            expect(Math.abs(geometry.research.top - geometry.profile.bottom)).toBeLessThanOrEqual(1);
            expect(geometry.eduCards[1].top).toBeGreaterThanOrEqual(geometry.eduCards[0].bottom);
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

        // Expandable publication card lifts gently on hover without zooming media until media itself is hovered.
        const expandableCard = page.locator(".publication-card.is-expandable").first();
        await expandableCard.scrollIntoViewIfNeeded();
        await expandableCard.locator(".publication-title").hover();
        await expect.poll(() => expandableCard.evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");
        expect(await expandableCard.locator(".video-media, .image-media").first().evaluate((el) => getComputedStyle(el).transform)).toBe("none");

        const mediaBox = expandableCard.locator(".publication-media--interactive");
        await mediaBox.hover();
        await expect.poll(() => expandableCard.locator(".media-expand-hint").evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.9);
        await expect.poll(() => expandableCard.locator(".video-media, .image-media").first().evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");

        // Non-expandable publication card (no abstract) does not lift as a clickable card on body hover.
        const staticPublication = page.locator(".publication-card:not(.is-expandable)").first();
        await staticPublication.scrollIntoViewIfNeeded();
        await staticPublication.locator(".publication-title").hover();
        expect(await staticPublication.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
    });

    test("passes automated WCAG 2.1/2.2 AA accessibility checks across page, nav popover, and lightbox", async ({ page }) => {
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

        const imageTrigger = page.locator("[data-lightbox-trigger]:has(img.image-media)").first();
        await imageTrigger.scrollIntoViewIfNeeded();
        await imageTrigger.click();
        await expect(page.locator("#media-lightbox")).toHaveAttribute("open", "");
        const lightboxAudit = await new AxeBuilder({ page })
            .include("#media-lightbox")
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze();
        expect(lightboxAudit.violations).toEqual([]);
    });
});
