/*
 * Build-time SEO and Generative Engine Optimization (GEO) generators:
 *   - Linked Schema.org @graph JSON-LD (WebSite, ProfilePage, Person, ScholarlyArticle)
 *   - /llms.txt plain-text research profile for AI assistants
 *   - /robots.txt and /sitemap.xml
 */

export const SITE_URL = "https://ashmrz.github.io";

const PROFILE = {
    name: "Ashkan Mirzaei",
    jobTitle: "Senior Gen AI Research Scientist",
    organization: "NVIDIA",
    focus: "Building World Foundation Models (Cosmos)",
    description: "Senior Gen AI Research Scientist at NVIDIA working on world foundation models, video generation, and 3D/4D scene reconstruction and editing.",
    bio: "I've always been fascinated by creating great visual content. That brought me to neural rendering and Gaussian splatting, and then to mixing them with diffusion and other generative models to create, reconstruct, and edit videos and 3D/4D scenes. Over time, I realized those same ideas are just as useful for another passion of mine, physical AI, since visual simulation helps train and test robots and autonomous systems. Now I'm on the NVIDIA Cosmos team building world foundation models. I did my PhD at the University of Toronto with advisors Igor Gilitschenski and Jonathan Kelly.",
    email: "ashkan.m10@gmail.com",
    image: `${SITE_URL}/media/profile.webp`,
    ogImage: `${SITE_URL}/media/og-card.png`,
    sameAs: [
        "https://www.linkedin.com/in/ashkan-mirzaei-6b9651145/",
        "https://scholar.google.com/citations?user=z8GwuTgAAAAJ&hl=en",
        "https://twitter.com/ashmrz10"
    ],
    education: [
        { institution: "University of Toronto", degree: "PhD in Computer Science", time: "Sep 2021 - May 2025" },
        { institution: "Sharif University of Technology", degree: "BSc in Computer Engineering", time: "Sep 2017 - Jun 2021" }
    ],
    knowsAbout: [
        "World Foundation Models",
        "Video Generation",
        "Video Editing",
        "3D and 4D Scene Reconstruction",
        "Gaussian Splatting",
        "Neural Rendering",
        "Physical AI"
    ]
};

const ARXIV_ID_PATTERN = /arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)/i;
const YEAR_PATTERN = /\b(20\d{2})\b/;

function extractYear(venue) {
    const match = YEAR_PATTERN.exec(venue);
    return match ? match[1] : undefined;
}

function extractArxivId(paper) {
    for (const candidate of [paper.paper, paper.url]) {
        if (typeof candidate !== "string") continue;
        const match = ARXIV_ID_PATTERN.exec(candidate);
        if (match) return match[1];
    }
    return null;
}

function parseAuthors(authorsText) {
    const cleaned = authorsText.trim();
    if (/team\b/i.test(cleaned)) {
        return [
            { "@type": "Organization", name: cleaned },
            { "@id": `${SITE_URL}/#person` }
        ];
    }

    return cleaned
        .split(",")
        .map((part) => part.replace(/[*†‡]/g, "").trim())
        .filter(Boolean)
        .map((name) => (
            name === PROFILE.name
                ? { "@id": `${SITE_URL}/#person` }
                : { "@type": "Person", name }
        ));
}

function buildScholarlyArticle(paper, index) {
    const node = {
        "@type": "ScholarlyArticle",
        "@id": `${SITE_URL}/#publication-${index}`,
        headline: paper.title,
        name: paper.title,
        author: parseAuthors(paper.authors)
    };

    const year = extractYear(paper.venue);
    if (year) node.datePublished = year;
    if (paper.venue) {
        node.isPartOf = {
            "@type": "PublicationEvent",
            name: paper.venue
        };
    }
    if (paper.abstract) node.abstract = paper.abstract;

    const primaryUrl = paper.url || paper.paper;
    if (primaryUrl) node.url = primaryUrl;
    if (paper.paper && paper.paper !== primaryUrl) node.sameAs = paper.paper;

    const arxivId = extractArxivId(paper);
    if (arxivId) {
        node.identifier = {
            "@type": "PropertyValue",
            propertyID: "arXiv",
            value: arxivId
        };
    }

    return node;
}

/** Builds a connected Schema.org `@graph` object covering site, profile, person, and publications. */
export function buildStructuredDataGraph({ papers }) {
    const publicationNodes = papers.map(buildScholarlyArticle);

    return {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "WebSite",
                "@id": `${SITE_URL}/#website`,
                url: `${SITE_URL}/`,
                name: PROFILE.name,
                description: PROFILE.description,
                publisher: { "@id": `${SITE_URL}/#person` },
                potentialAction: {
                    "@type": "SearchAction",
                    target: {
                        "@type": "EntryPoint",
                        urlTemplate: `${SITE_URL}/?q={search_term_string}`
                    },
                    "query-input": "required name=search_term_string"
                }
            },
            {
                "@type": "ProfilePage",
                "@id": `${SITE_URL}/#profile`,
                url: `${SITE_URL}/`,
                name: PROFILE.name,
                isPartOf: { "@id": `${SITE_URL}/#website` },
                mainEntity: { "@id": `${SITE_URL}/#person` },
                primaryImageOfPage: {
                    "@type": "ImageObject",
                    url: PROFILE.ogImage,
                    width: 1200,
                    height: 630
                }
            },
            {
                "@type": "Person",
                "@id": `${SITE_URL}/#person`,
                name: PROFILE.name,
                url: `${SITE_URL}/`,
                image: PROFILE.image,
                description: PROFILE.description,
                jobTitle: PROFILE.jobTitle,
                worksFor: {
                    "@type": "Organization",
                    name: PROFILE.organization
                },
                alumniOf: PROFILE.education.map((entry) => ({
                    "@type": "CollegeOrUniversity",
                    name: entry.institution
                })),
                knowsAbout: PROFILE.knowsAbout,
                sameAs: PROFILE.sameAs
            },
            {
                "@type": "ItemList",
                "@id": `${SITE_URL}/#publications`,
                name: `Publications by ${PROFILE.name}`,
                numberOfItems: publicationNodes.length,
                itemListElement: publicationNodes.map((article, index) => ({
                    "@type": "ListItem",
                    position: index + 1,
                    item: { "@id": article["@id"] }
                }))
            },
            ...publicationNodes
        ]
    };
}

/** Serializes the Schema.org graph safely for embedding inside `<script type="application/ld+json">`. */
export function renderStructuredData(content) {
    const json = JSON.stringify(buildStructuredDataGraph(content)).replace(/</g, "\\u003c");
    return `<script type="application/ld+json">${json}</script>`;
}

/** Renders `/llms.txt` following the llmstxt.org convention from build-time content data. */
export function renderLlmsTxt({ papers, experience }) {
    const lines = [
        `# ${PROFILE.name}`,
        "",
        `> ${PROFILE.jobTitle} at ${PROFILE.organization}. ${PROFILE.focus}.`,
        "",
        PROFILE.bio,
        "",
        "## Links",
        "",
        `- Website: ${SITE_URL}/`,
        `- Email: mailto:${PROFILE.email}`,
        `- Google Scholar: ${PROFILE.sameAs[1]}`,
        `- LinkedIn: ${PROFILE.sameAs[0]}`,
        `- X / Twitter: ${PROFILE.sameAs[2]}`,
        "",
        "## Experience",
        ""
    ];

    for (const item of [...experience].reverse()) {
        lines.push(`- **${item.title}**, ${item.company} (${item.time})`);
    }

    lines.push("", "## Education", "");
    for (const item of PROFILE.education) {
        lines.push(`- **${item.degree}**, ${item.institution} (${item.time})`);
    }

    lines.push("", `## Publications (${papers.length})`, "");
    for (const paper of papers) {
        const links = [];
        if (paper.url) links.push(`[Project](${paper.url})`);
        if (paper.paper && paper.paper !== paper.url) links.push(`[Paper](${paper.paper})`);
        const linkSuffix = links.length > 0 ? ` — ${links.join(" · ")}` : "";
        lines.push(`- **${paper.title}** (${paper.venue}) — ${paper.authors}${linkSuffix}`);
    }

    lines.push("");
    return lines.join("\n");
}

/** Renders `/robots.txt` welcoming search and AI crawlers and pointing to the sitemap. */
export function renderRobotsTxt() {
    return [
        "User-agent: *",
        "Allow: /",
        "",
        `Sitemap: ${SITE_URL}/sitemap.xml`,
        ""
    ].join("\n");
}

/** Renders `/sitemap.xml` with the build date as `lastmod`. */
export function renderSitemapXml() {
    const lastmod = new Date().toISOString().slice(0, 10);
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        "    <url>",
        `        <loc>${SITE_URL}/</loc>`,
        `        <lastmod>${lastmod}</lastmod>`,
        "    </url>",
        "</urlset>",
        ""
    ].join("\n");
}
