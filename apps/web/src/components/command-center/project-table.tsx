"use client";

// Proje tablosu (Linear Projects çizgisinde): ilerleme halkası, ad, şu anki aşama, durum, ilerleme yüzdesi,
// ekip, son hareket. Sıra kenar çubuğuyla tek sıradır: tutamaktan sürükleyince ya da Alt+↑/↓ ile
// /api/project-order'ye yazılır (koordinatörün iş önceliği de bu sıradır). Satıra tıklamak grafikte vurgular.
import {
  Activity,
  CircleAlert,
  CirclePause,
  Diamond,
  GripVertical,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ProjectStatus, ProjectRow } from "@/lib/command-center-types";
import { percent } from "@/lib/language";
import { commandCenterTexts } from "@/lib/strings";
import { Ring, Face, shortDuration } from "./parts";

const t = commandCenterTexts;
/** Ekip sütununda en çok bu kadar yüz; fazlası "+n". */
const TEAM_MAX = 2;

const STATUS_ICON: Partial<Record<ProjectStatus, LucideIcon>> = {
  takildi: CircleAlert,
  yolunda: Activity,
  karar: Diamond,
  baslamadi: CirclePause,
};

function move<T>(list: T[], sender: number, recipient: number): T[] {
  const newValue = [...list];
  const [o] = newValue.splice(sender, 1);
  newValue.splice(recipient, 0, o!);
  return newValue;
}

export function ProjectTable({
  projeler: projects,
  selected,
  onSelect,
  now,
}: {
  projeler: ProjectRow[];
  selected: string | null;
  onSelect: (slug: string) => void;
  now: number;
}) {
  const router = useRouter();
  // Yerel sıra: sürükleme hemen görünür, sunucu yanıtı (canlı akış) gelince ona döner.
  const [order, setOrder] = useState<string[] | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [target, setTarget] = useState<{ slug: string; yer: "ust" | "alt" } | null>(null);
  const [error, setError] = useState(false);

  const incomingOrder = projects.map((p) => p.slug).join("|");
  const [previousOrder, setPreviousOrder] = useState(incomingOrder);
  if (previousOrder !== incomingOrder) {
    setPreviousOrder(incomingOrder);
    setOrder(null);
  }

  const lines = order ? order.flatMap((s) => projects.find((p) => p.slug === s) ?? []) : projects;

  const save = async (newValue: string[]) => {
    setOrder(newValue);
    setError(false);
    try {
      const res = await fetch("/api/project-order", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slugs: newValue }),
      });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setOrder(null);
      setError(true);
    }
  };

  const release = () => {
    if (!drag || !target || drag === target.slug) return;
    const slugs = lines.map((p) => p.slug);
    const sender = slugs.indexOf(drag);
    let recipient = slugs.indexOf(target.slug) + (target.yer === "alt" ? 1 : 0);
    if (sender < recipient) recipient -= 1;
    if (sender !== recipient) void save(move(slugs, sender, recipient));
  };

  const keyboard = (e: React.KeyboardEvent, i: number) => {
    const down = e.key === "ArrowDown";
    if (!down && e.key !== "ArrowUp") return;
    e.preventDefault();
    const j = down ? i + 1 : i - 1;
    if (j < 0 || j >= lines.length) return;
    if (e.altKey) {
      void save(
        move(
          lines.map((p) => p.slug),
          i,
          j,
        ),
      );
      return;
    }
    onSelect(lines[j]!.slug);
    (e.currentTarget.parentElement?.children[j + 1] as HTMLElement | undefined)?.focus();
  };

  return (
    <div className="km-tablo" role="table" aria-label={t.projeler}>
      <div className="km-th" role="row">
        <span role="columnheader" aria-label={t.sutun.ilerleme} />
        <span role="columnheader">{t.sutun.proje}</span>
        <span role="columnheader">{t.sutun.asama}</span>
        <span role="columnheader">{t.sutun.durum}</span>
        <span role="columnheader">{t.sutun.ilerleme}</span>
        <span role="columnheader">{t.sutun.ekip}</span>
        <span role="columnheader" className="km-col-zaman">
          {t.sutun.hareket}
        </span>
      </div>
      {lines.map((p, i) => {
        const Icon = STATUS_ICON[p.durum];
        const select = p.slug === selected;
        return (
          <div
            key={p.slug}
            role="row"
            className="km-tr"
            tabIndex={select ? 0 : -1}
            data-secili={select || undefined}
            data-yok={!p.harita || undefined}
            data-surukleniyor={drag === p.slug || undefined}
            data-hedef={target?.slug === p.slug && drag !== p.slug ? target.yer : undefined}
            aria-selected={select}
            onClick={() => onSelect(p.slug)}
            onKeyDown={(e) => keyboard(e, i)}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              setTarget({ slug: p.slug, yer: e.clientY < r.top + r.height / 2 ? "ust" : "alt" });
            }}
            onDrop={(e) => {
              e.preventDefault();
              release();
            }}
          >
            <span
              className="km-tut"
              draggable
              title={t.drag}
              aria-hidden
              onDragStart={(e) => {
                setDrag(p.slug);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", p.slug);
                const line = e.currentTarget.parentElement;
                if (line) e.dataTransfer.setDragImage(line, 24, 20);
              }}
              onDragEnd={() => {
                setDrag(null);
                setTarget(null);
              }}
            >
              <GripVertical />
            </span>
            <span role="cell">
              <Ring oran={p.oran} renk={p.renk} />
            </span>
            <span role="cell" className="km-ad-blok">
              <span className="km-ad">
                <span>{p.ad}</span>
              </span>
              <span className="km-alt2">
                {p.asama ? `${p.asama.ad} · ${p.asama.sira} / ${p.asama.sayi}` : t.noMap}
              </span>
            </span>
            <span role="cell" className="km-asama">
              {p.asama ? (
                <>
                  <span>{p.asama.ad}</span>
                  <span className="sayi">
                    {p.asama.sira} / {p.asama.sayi}
                  </span>
                </>
              ) : (
                <span>{p.harita ? t.durum.baslamadi : t.noMap}</span>
              )}
            </span>
            <span
              role="cell"
              className="km-saglik"
              data-durum={p.durum}
              title={p.durumMetni ?? undefined}
            >
              {Icon ? <Icon aria-hidden /> : null}
              <span className="km-yazi">{t.durum[p.durum]}</span>
            </span>
            <span role="cell" className="km-yuzde sayi">
              {p.oran === null ? "—" : percent(Math.round(p.oran * 100))}
            </span>
            <span role="cell" className="km-ekipler">
              {p.ekip.length ? (
                <>
                  {p.ekip.slice(0, TEAM_MAX).map((u) => (
                    <Face
                      key={u.rol}
                      durum={u.durum}
                      height={20}
                      etiket={`${u.ad}: ${t.teamStatus[u.durum]}`}
                    />
                  ))}
                  {p.ekip.length > TEAM_MAX && (
                    <span
                      className="km-fazla sayi"
                      title={p.ekip
                        .slice(TEAM_MAX)
                        .map((u) => u.ad)
                        .join(", ")}
                    >
                      +{p.ekip.length - TEAM_MAX}
                    </span>
                  )}
                </>
              ) : (
                <span className="km-tire km-ekip-tire">—</span>
              )}
            </span>
            <span role="cell" className="km-col-zaman sayi">
              {p.sonHareket ? shortDuration(p.sonHareket, now) : "—"}
            </span>
          </div>
        );
      })}
      {error && (
        <p className="km-hata" role="alert" style={{ marginLeft: 12 }}>
          {t.orderError}
        </p>
      )}
    </div>
  );
}
