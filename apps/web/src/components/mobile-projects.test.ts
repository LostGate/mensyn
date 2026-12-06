import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Project } from "@workspace/db";
import { MobileProjects } from "./mobile-projects";

const p = (slug: string, name: string) =>
  ({ id: slug, slug, name, accentColor: "blue" }) as unknown as Project;
const href = (slug?: string) => (slug ? `/?proje=${slug}` : "/");

describe("MobileProjects", () => {
  it("telefonda genel oturum + her proje için bağlantı verir, seçili olan işaretli", () => {
    const html = renderToStaticMarkup(
      createElement(MobileProjects, {
        projects: [p("workspace", "Workspace"), p("eski-oyun", "Roblox")],
        activeSlug: "workspace",
        href,
      }),
    );
    expect(html).toContain("mobil:flex");
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/?proje=workspace"');
    expect(html).toContain('href="/?proje=eski-oyun"');
    expect(html).toMatch(/<a(?=[^>]*proje=workspace")(?=[^>]*aria-current="page")/);
    expect(html).not.toMatch(/<a(?=[^>]*proje=eski-oyun")(?=[^>]*aria-current)/);
  });
});
