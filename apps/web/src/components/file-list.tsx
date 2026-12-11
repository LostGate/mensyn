// Teslim dosyaları (shadcn Attachment kalıbı): kare ikon kutusu, ad, tür · boyut, ayrı indirme düğmesi.
// Sunucu ve istemci bileşenlerinde kullanılır.
import { Download, FileImage, FileSpreadsheet, FileText, Presentation, File } from "lucide-react";
import type { TaskFile } from "@/lib/files";
import { deliveryExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";

const OPENABLE = /\.(pdf|png|jpe?g|gif|webp|txt|md|csv)$/i;

function url(taskId: string, name: string, download: boolean): string {
  const path = name.split("/").map(encodeURIComponent).join("/");
  return `/api/file/${taskId}/${path}${download ? "?download=1" : ""}`;
}

export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function kind(name: string): { Icon: typeof File; label: string; color: string } {
  if (/\.pptx?$/i.test(name))
    return { Icon: Presentation, label: deliveryExtraText.tur.sunum, color: "text-accent-amber" };
  if (/\.(xlsx?|csv)$/i.test(name))
    return {
      Icon: FileSpreadsheet,
      label: deliveryExtraText.tur.tablo,
      color: "text-accent-green",
    };
  if (/\.pdf$/i.test(name))
    return { Icon: FileText, label: deliveryExtraText.tur.pdf, color: "text-status-error" };
  if (/\.(docx?)$/i.test(name))
    return { Icon: FileText, label: deliveryExtraText.tur.belge, color: "text-accent-blue" };
  if (/\.(md|txt)$/i.test(name))
    return { Icon: FileText, label: deliveryExtraText.tur.metin, color: "text-muted-foreground" };
  if (/\.(png|jpe?g|gif|webp|svg)$/i.test(name))
    return { Icon: FileImage, label: deliveryExtraText.tur.gorsel, color: "text-accent-purple" };
  return { Icon: File, label: deliveryExtraText.tur.dosya, color: "text-muted-foreground" };
}

export function FileList({
  taskId,
  files,
  compact = false,
}: {
  taskId: string;
  files: TaskFile[];
  compact?: boolean;
}) {
  if (files.length === 0) return null;
  return (
    <ul className={cn("flex flex-col", compact ? "gap-1.5" : "gap-2")}>
      {files.map((f) => {
        const { Icon, label, color } = kind(f.ad);
        const openable = OPENABLE.test(f.ad);
        const Row = openable ? "a" : "div";
        return (
          <li key={f.ad} className="relative">
            <Row
              {...(openable
                ? { href: url(taskId, f.ad, false), target: "_blank", rel: "noreferrer" }
                : {})}
              className={cn(
                "hover:bg-muted/60 transition-soft flex items-center gap-3 rounded-xl border pr-12 transition-colors",
                compact ? "px-2.5 py-2" : "px-3 py-2.5",
              )}
            >
              <span
                className={cn(
                  "bg-muted flex shrink-0 items-center justify-center rounded-lg",
                  compact ? "size-8" : "size-10",
                )}
                aria-hidden
              >
                <Icon className={cn(compact ? "size-4" : "size-5", color)} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{f.ad}</span>
                <span className="text-subtle-foreground text-xs">
                  {label} · {size(f.boyut)}
                </span>
              </span>
            </Row>
            <a
              href={url(taskId, f.ad, true)}
              download
              className="text-muted-foreground hover:text-foreground hover:bg-muted absolute top-1/2 right-2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full"
              aria-label={deliveryExtraText.downloadName(f.ad)}
              title={deliveryExtraText.indir}
            >
              <Download className="size-4" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
