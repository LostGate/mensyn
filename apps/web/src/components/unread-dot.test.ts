import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { UnreadMap, Project } from "@workspace/db";

// Kenar çubuğu göstergeleri bir kez main dışında kaldı ve görünmez oldu (2026-10-30): proje
// listesinin, mobil çiplerin okunmamış durumunu gerçekten çizdiğini burada sabitliyoruz.
const status = vi.hoisted(() => ({ harita: {} as UnreadMap }));
vi.mock("@/lib/unread", () => ({
  GENERAL: "",
  useUnread: () => status.harita,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }) }));

const { ProjectList } = await import("./project-list");
const { MobileProjects } = await import("./mobile-projects");

const p = (slug: string, name: string) =>
  ({ id: slug, slug, name, accentColor: "blue" }) as unknown as Project;
const projects = [p("robot", "Robot"), p("oyun", "Oyun"), p("site", "Site")];

const edge = () =>
  renderToStaticMarkup(
    createElement(ProjectList, { projects, showProjects: true, base: "/" }),
  );

/** `href`li bağlantının içindeki nokta türü (yoksa null). */
const dot = (html: string, href: string) => {
  const a = html.match(new RegExp(`<a[^>]*href="${href.replace(/[?]/g, "\\?")}"[^>]*>.*?</a>`));
  return a?.[0].match(/data-okunmamis="(\w+)"/)?.[1] ?? null;
};

describe("kenar çubuğu okunmamış göstergesi", () => {
  it("okunmamışı olan her proje satırında türüne göre nokta, adı koyu", () => {
    status.harita = { robot: "yeni", oyun: "soru", "": "sonuc" };
    const html = edge();
    expect(dot(html, "/?proje=robot")).toBe("yeni");
    expect(dot(html, "/?proje=oyun")).toBe("soru");
    expect(dot(html, "/")).toBe("sonuc");
    expect(dot(html, "/?proje=site")).toBeNull();
    expect(html).toMatch(/aria-label="Cevabınızı bekleyen soru var"/);
    expect(html).toMatch(/href="\/\?proje=robot"[^>]*>.*?font-medium[^"]*">Robot</);
  });

  it("okunmamış yoksa nokta çizilmez", () => {
    status.harita = {};
    expect(edge()).not.toContain("data-okunmamis");
  });

  it("telefon çiplerinde de aynı nokta", () => {
    status.harita = { oyun: "sonuc" };
    const html = renderToStaticMarkup(
      createElement(MobileProjects, {
        projects,
        activeSlug: undefined,
        href: (s?: string) => (s ? `/?proje=${s}` : "/"),
      }),
    );
    expect(dot(html, "/?proje=oyun")).toBe("sonuc");
    expect(dot(html, "/?proje=robot")).toBeNull();
  });
});
