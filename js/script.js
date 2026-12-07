import { initCardSpecular } from "./card-specular.js";
import { initExperienceTimeline } from "./experience-timeline.js";
import { initGallery } from "./gallery.js";
import { initLiquidGlass } from "./liquid-glass.js";
import { initMeshBackground } from "./mesh-background.js";
import { initPublications } from "./publications/index.js";
import { initSectionNav } from "./section-nav.js";

function syncFooterYear() {
    const yearElement = document.getElementById("current-year");
    if (yearElement) {
        yearElement.textContent = String(new Date().getFullYear());
    }
}

initMeshBackground();
const sectionNav = initSectionNav();
initExperienceTimeline();
initPublications({ closeNavMenu: sectionNav.closeMenu });
initGallery();
initLiquidGlass();
initCardSpecular();
syncFooterYear();
