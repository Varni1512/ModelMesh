import { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { DocBlockRenderer } from "@/components/docs/doc-blocks";
import { DocsLayout } from "@/components/docs/docs-layout";
import type { DocLanguage } from "@/components/docs/docs-types";
import {
  DOC_CATEGORIES,
  DOC_PAGES,
  getAdjacentDocPages,
  getDocPageBySlug,
} from "@/data/docs";

export function DocsPage() {
  const { slug } = useParams<{ slug?: string }>();
  const location = useLocation();
  const [preferredLanguage, setPreferredLanguage] =
    useState<DocLanguage>("curl");

  const activePage = getDocPageBySlug(slug);
  const { prevPage, nextPage } = getAdjacentDocPages(activePage.slug);

  useEffect(() => {
    if (location.hash) {
      const id = location.hash.slice(1);
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
    }
    window.scrollTo({ top: 0 });
  }, [activePage.slug, location.hash]);

  return (
    <DocsLayout
      categories={DOC_CATEGORIES}
      pages={DOC_PAGES}
      activePage={activePage}
      prevPage={prevPage}
      nextPage={nextPage}
    >
      <DocBlockRenderer
        blocks={activePage.blocks}
        preferredLanguage={preferredLanguage}
        onSelectLanguage={setPreferredLanguage}
      />
    </DocsLayout>
  );
}
