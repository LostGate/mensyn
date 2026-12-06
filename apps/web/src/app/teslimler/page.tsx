// Teslimler sayfası 2026-10-30 sadeleştirmesinde kalktı; yer imleri ve bildirim bağlantıları kırılmasın diye
// eski adres yeni yerine yönlendirilir: Dosyalar › Teslimler (eşleme lib/sayfa-adresleri.ts).
import { redirect } from "next/navigation";
import { oldAddress } from "@/lib/page-urls";

export default async function DeliveriesRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(oldAddress.teslimler(await searchParams));
}
