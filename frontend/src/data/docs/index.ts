import type { DocCategory, DocPage } from "@/components/docs/docs-types";
import { API_AND_TESTING_PAGES } from "./api-and-testing";
import { CORE_CONCEPT_PAGES } from "./core-concepts";
import { GETTING_STARTED_PAGES } from "./getting-started";
import { INTEGRATION_PAGES } from "./integrations";
import { PROVIDER_PAGES } from "./providers";

export const DOC_PAGES: DocPage[] = [
  ...GETTING_STARTED_PAGES,
  ...CORE_CONCEPT_PAGES,
  ...PROVIDER_PAGES,
  ...API_AND_TESTING_PAGES,
  ...INTEGRATION_PAGES,
];

export const DOC_CATEGORIES: DocCategory[] = [
  {
    id: "getting-started",
    title: "Getting Started",
    items: GETTING_STARTED_PAGES.map((p) => ({ slug: p.slug, title: p.title })),
  },
  {
    id: "core-concepts",
    title: "Core Concepts",
    items: CORE_CONCEPT_PAGES.map((p) => ({ slug: p.slug, title: p.title })),
  },
  {
    id: "providers",
    title: "Provider Guides",
    items: PROVIDER_PAGES.map((p) => ({ slug: p.slug, title: p.title })),
  },
  {
    id: "api-and-testing",
    title: "API Reference & Testing",
    items: API_AND_TESTING_PAGES.map((p) => ({ slug: p.slug, title: p.title })),
  },
  {
    id: "integrations",
    title: "Integration Guides",
    items: INTEGRATION_PAGES.map((p) => ({ slug: p.slug, title: p.title })),
  },
];

export function getDocPageBySlug(slug?: string): DocPage {
  if (!slug) return DOC_PAGES[0];
  return DOC_PAGES.find((p) => p.slug === slug) ?? DOC_PAGES[0];
}

export function getAdjacentDocPages(slug: string): {
  prevPage?: DocPage;
  nextPage?: DocPage;
} {
  const index = DOC_PAGES.findIndex((p) => p.slug === slug);
  if (index === -1) {
    return { nextPage: DOC_PAGES[1] };
  }
  return {
    prevPage: index > 0 ? DOC_PAGES[index - 1] : undefined,
    nextPage: index < DOC_PAGES.length - 1 ? DOC_PAGES[index + 1] : undefined,
  };
}
