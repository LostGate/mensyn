// Ayarlar: uygulama kabuğunun (kenar çubuğu) dışında, pencerenin tamamını kaplayan ayrı sayfa.
import type { Metadata } from "next";
import { sectionFrom } from "@/components/settings/section-ids";
import { SettingsView } from "@/components/settings/settings-view";
import { settingsText } from "@/lib/strings-settings";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return { title: settingsText.title };
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { section } = await searchParams;
  return <SettingsView initial={sectionFrom(section)} />;
}
