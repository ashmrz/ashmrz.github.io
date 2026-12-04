function getSectionTitle(section) {
    if (section.dataset.navTitle) return section.dataset.navTitle.trim();
    const heading = section.querySelector("h2");
    if (heading) return heading.textContent.trim();
    return section.id.charAt(0).toUpperCase() + section.id.slice(1);
}

/**
 * Populates the floating section disclosure popover from each `<section id="...">`,
 * publishes its dimensions to CSS (`--nav-right`, `--nav-height`), and keeps the
 * active section indicator aligned with scroll position.
 */
export function initSectionNav() {
    const toggleButton = document.getElementById("nav-current");
    const menuList = document.getElementById("nav-list");
    const currentLabel = document.getElementById("current-section-name");
    const sections = Array.from(document.querySelectorAll("section[id]"));

    if (!toggleButton || !menuList || !currentLabel || sections.length === 0) {
        return { closeMenu() {} };
    }

    const supportsPopover = typeof menuList.showPopover === "function" && menuList.hasAttribute("popover");

    function syncNavDimensions() {
        const rect = toggleButton.getBoundingClientRect();
        if (rect.width <= 0) return;

        document.documentElement.style.setProperty("--nav-right", `${Math.ceil(rect.right)}px`);
        document.documentElement.style.setProperty("--nav-height", `${Math.round(rect.height)}px`);
    }

    function syncExpandedState(isOpen) {
        toggleButton.classList.toggle("is-open", isOpen);
        toggleButton.setAttribute("aria-expanded", String(isOpen));
        if (!supportsPopover) {
            menuList.classList.toggle("is-open", isOpen);
        }
    }

    function closeMenu() {
        if (supportsPopover) {
            if (menuList.matches(":popover-open")) {
                menuList.hidePopover();
            }
        } else {
            syncExpandedState(false);
        }
    }

    const buttonsBySection = new Map();

    for (const section of sections) {
        const listItem = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "nav-item";
        button.textContent = getSectionTitle(section);
        button.addEventListener("click", () => {
            section.scrollIntoView();
            closeMenu();
        });

        listItem.append(button);
        menuList.append(listItem);
        buttonsBySection.set(section, button);
    }

    if (supportsPopover) {
        menuList.addEventListener("toggle", (event) => {
            syncExpandedState(event.newState === "open");
        });
    } else {
        toggleButton.addEventListener("click", () => {
            syncExpandedState(!menuList.classList.contains("is-open"));
        });

        document.addEventListener("click", (event) => {
            if (!toggleButton.contains(event.target) && !menuList.contains(event.target)) {
                closeMenu();
            }
        });

        document.addEventListener("keydown", (event) => {
            if (event.key !== "Escape" || !menuList.classList.contains("is-open")) return;
            closeMenu();
            toggleButton.focus();
        });
    }

    const resizeObserver = new ResizeObserver(syncNavDimensions);
    resizeObserver.observe(toggleButton);
    window.addEventListener("resize", syncNavDimensions, { passive: true });
    syncNavDimensions();

    const topEdgeFade = document.querySelector(".top-edge-fade");
    const publicationsSection = document.getElementById("publications");
    let scrollFadeFrameId = 0;

    function syncScrolledState() {
        scrollFadeFrameId = 0;
        if (!topEdgeFade || !publicationsSection) return;

        // Ramp smoothly from 0 to 1 as the Publications heading and cards glide into the top chrome zone.
        const chromeBottom = toggleButton.getBoundingClientRect().bottom;
        const sectionTop = publicationsSection.getBoundingClientRect().top;
        const rampStart = chromeBottom + 16;
        const rampDistance = 72;
        const linear = Math.max(0, Math.min(1, (rampStart - sectionTop) / rampDistance));
        const eased = linear * linear * (3 - 2 * linear);

        topEdgeFade.style.setProperty("--top-fade-progress", eased.toFixed(3));
        topEdgeFade.classList.toggle("is-active", eased > 0.001);
    }

    function scheduleScrolledSync() {
        if (scrollFadeFrameId) return;
        scrollFadeFrameId = requestAnimationFrame(syncScrolledState);
    }

    window.addEventListener("scroll", scheduleScrolledSync, { passive: true });
    window.addEventListener("resize", scheduleScrolledSync, { passive: true });
    syncScrolledState();

    // Activate a section once it crosses a line 15% below the top of the viewport.
    const scrollSpy = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;

            currentLabel.textContent = getSectionTitle(entry.target);
            requestAnimationFrame(syncNavDimensions);

            for (const [section, button] of buttonsBySection) {
                const isCurrent = section === entry.target;
                button.classList.toggle("is-active", isCurrent);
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

    for (const section of sections) {
        scrollSpy.observe(section);
    }

    return { closeMenu };
}
