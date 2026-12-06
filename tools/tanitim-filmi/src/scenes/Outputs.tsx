// Sahne 3 (16 vuruş): ekibin ürettiği gerçek çıktılar, vuruşa oturan hızlı bir montaj.
// Altı plan: çalışan onboarding ekranları, açılan web sayfası, görsel seçimi, PDF rapor, geçen testler,
// birleşen kod. Her planın köşesinde işi yapan ajanın maskotu.
import type React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { Backdrop, Caption, CAP_W, pick, UiLayer, useLayout } from "../film/kit";
import { MONO, SANS, SERIF } from "../fonts";
import { BRAND } from "../logo/Logo";
import { b, EASE_IN_OUT, EASE_OUT, kf } from "../timing";

/** Plan başlangıçları (sahne içi vuruş). */
export const SHOTS = [0, 2.5, 5, 7.5, 10, 13] as const;
export const OUT_LEN = 16;

const C = {
  bg: "#191919",
  panel: "#212120",
  line: "rgba(255,255,255,0.09)",
  text: "#f4f3ef",
  dim: "rgba(244,243,239,0.55)",
  green: "#84b35a",
  purple: "#a383f5",
};

const Chip: React.FC<{ who: string; face: string; what: string }> = ({ who, face, what }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: SANS, fontSize: 19 }}>
    <Img src={staticFile(`faces/${face}.png`)} style={{ width: 34, height: 34, borderRadius: 999, objectFit: "cover", background: "#2a2a28" }} />
    <span style={{ color: C.text, fontWeight: 600 }}>{who}</span>
    <span style={{ color: C.dim }}>{what}</span>
  </div>
);

const Frame: React.FC<{
  title: string;
  chip: React.ReactNode;
  w: number;
  h: number;
  children: React.ReactNode;
}> = ({ title, chip, w, h, children }) => (
  <div
    style={{
      width: w,
      height: h,
      borderRadius: 20,
      background: C.bg,
      boxShadow: "0 0 0 1px rgba(255,255,255,0.1), 0 50px 120px -30px rgba(0,0,0,0.9)",
      overflow: "hidden",
      display: "flex",
      flexDirection: "column",
    }}
  >
    <div
      style={{
        height: 62,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "0 22px",
        borderBottom: `1px solid ${C.line}`,
        fontFamily: SANS,
      }}
    >
      <div style={{ display: "flex", gap: 8 }}>
        {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
          <span key={c} style={{ width: 13, height: 13, borderRadius: 99, background: c, opacity: 0.85 }} />
        ))}
      </div>
      <span style={{ color: C.text, fontSize: 19, fontWeight: 500, flex: 1 }}>{title}</span>
      {chip}
    </div>
    <div style={{ position: "relative", flex: 1, overflow: "hidden" }}>{children}</div>
  </div>
);

/* ---------- 1. Onboarding ekranları (Pixel) ---------- */
const STEPS = [
  { t: "Welcome to Mensyn", s: "Your AI team, on your desktop.", btn: "Get started" },
  { t: "Connect Claude", s: "Sign in once. Your team uses it.", btn: "Connect" },
  { t: "Pick a project", s: "Point the team at a folder.", btn: "Open project" },
];
const Onboarding: React.FC<{ t: number }> = ({ t }) => {
  const k = Math.min(2, Math.floor(t * 3.2));
  const local = t * 3.2 - k;
  const press = kf(local, [0.62, 0.72, 0.85], [0, 1, 0]);
  return (
    <AbsoluteFill style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 34, background: "#151515" }}>
      {STEPS.map((st, i) => {
        const on = i === k;
        const done = i < k;
        return (
          <div
            key={i}
            style={{
              width: 270,
              height: 470,
              borderRadius: 34,
              background: on ? "#1f1f1e" : "#1a1a19",
              boxShadow: on ? `0 0 0 2px ${BRAND}, 0 30px 70px -20px rgba(217,119,87,0.45)` : "0 0 0 1px rgba(255,255,255,0.08)",
              padding: "34px 24px",
              display: "flex",
              flexDirection: "column",
              fontFamily: SANS,
              scale: on ? "1.04" : "0.96",
              opacity: on ? 1 : done ? 0.55 : 0.75,
            }}
          >
            <div style={{ display: "flex", gap: 6, marginBottom: 30 }}>
              {[0, 1, 2].map((d) => (
                <span key={d} style={{ height: 5, flex: 1, borderRadius: 9, background: d <= i ? BRAND : "rgba(255,255,255,0.12)" }} />
              ))}
            </div>
            <div
              style={{
                width: 74,
                height: 74,
                borderRadius: 22,
                background: i === 0 ? BRAND : i === 1 ? "#6aabf1" : C.green,
                marginBottom: 26,
                display: "grid",
                placeItems: "center",
                color: "#151515",
                fontSize: 36,
                fontWeight: 700,
              }}
            >
              {done ? "✓" : i + 1}
            </div>
            <div style={{ color: C.text, fontSize: 30, fontWeight: 650, letterSpacing: "-0.02em", lineHeight: 1.1 }}>{st.t}</div>
            <div style={{ color: C.dim, fontSize: 18, marginTop: 12, lineHeight: 1.35 }}>{st.s}</div>
            <div style={{ flex: 1 }} />
            <div
              style={{
                height: 54,
                borderRadius: 14,
                background: on ? C.text : "rgba(255,255,255,0.08)",
                color: on ? "#151515" : C.dim,
                display: "grid",
                placeItems: "center",
                fontSize: 19,
                fontWeight: 600,
                scale: on ? String(1 - press * 0.06) : "1",
              }}
            >
              {done ? "Done" : st.btn}
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

/* ---------- 2. Web sayfası (Bolt) ---------- */
const WebPage: React.FC<{ t: number }> = ({ t }) => {
  const load = kf(t, [0, 0.3], [0, 1], EASE_OUT);
  const hero = kf(t, [0.2, 0.5], [0, 1], EASE_OUT);
  const scroll = kf(t, [0.55, 1], [0, 1], EASE_IN_OUT);
  return (
    <AbsoluteFill style={{ background: "#f7f5f0" }}>
      <div style={{ height: 52, background: "#ecebe6", display: "flex", alignItems: "center", padding: "0 20px", gap: 14 }}>
        <div style={{ flex: 1, height: 32, borderRadius: 10, background: "#fff", display: "flex", alignItems: "center", padding: "0 14px", fontFamily: SANS, fontSize: 17, color: "#555" }}>
          <span style={{ color: "#2b8a3e", marginRight: 8 }}>●</span>mensyn.dev
        </div>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 52, height: 3, background: BRAND, width: `${load * 100}%`, opacity: 1 - kf(t, [0.32, 0.4], [0, 1]) }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 52, bottom: 0, overflow: "hidden" }}>
        <div style={{ translate: `0 ${-scroll * 300}px`, padding: "54px 70px", fontFamily: SANS }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 60, opacity: hero }}>
            <span style={{ fontWeight: 700, fontSize: 26, color: "#191919" }}>Mensyn</span>
            <span style={{ display: "flex", gap: 30, fontSize: 18, color: "#555" }}>
              <span>Features</span><span>Docs</span><span>GitHub</span>
            </span>
          </div>
          <div style={{ fontSize: 72, fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1.0, color: "#191919", opacity: hero, translate: `0 ${(1 - hero) * 30}px` }}>
            Your AI team,
            <br />
            <span style={{ color: BRAND }}>on your desktop.</span>
          </div>
          <div style={{ display: "flex", gap: 16, marginTop: 36, opacity: hero }}>
            <span style={{ background: "#191919", color: "#fff", borderRadius: 14, padding: "16px 28px", fontSize: 20, fontWeight: 600 }}>Download for Windows</span>
            <span style={{ border: "1.5px solid #191919", color: "#191919", borderRadius: 14, padding: "16px 28px", fontSize: 20, fontWeight: 600 }}>Star on GitHub</span>
          </div>
          <div style={{ display: "flex", gap: 20, marginTop: 70 }}>
            {["Six agents", "One inbox", "Phone approvals"].map((x, i) => (
              <div key={x} style={{ flex: 1, height: 170, borderRadius: 18, background: "#fff", boxShadow: "0 1px 0 rgba(0,0,0,0.06), 0 10px 30px -12px rgba(0,0,0,0.15)", padding: 24 }}>
                <div style={{ width: 40, height: 40, borderRadius: 12, background: [BRAND, "#6aabf1", C.green][i], marginBottom: 18 }} />
                <div style={{ fontSize: 22, fontWeight: 650, color: "#191919" }}>{x}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ---------- 3. Görsel seçimi (Luna) ---------- */
const ART = [
  "radial-gradient(120% 90% at 20% 20%, #ffb38a 0%, #d97757 35%, #3a1d2e 80%)",
  "radial-gradient(100% 100% at 80% 30%, #9fd3ff 0%, #4f7fe0 40%, #141a3a 85%)",
  "conic-gradient(from 210deg at 60% 55%, #191919, #d97757, #f3d9a4, #84b35a, #191919)",
];
const Images: React.FC<{ t: number }> = ({ t }) => {
  const pickT = kf(t, [0.5, 0.7], [0, 1], EASE_OUT);
  return (
    <AbsoluteFill style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 26, background: "#151515" }}>
      {ART.map((bg, i) => {
        const appear = kf(t, [i * 0.08, i * 0.08 + 0.25], [0, 1], EASE_OUT);
        const chosen = i === 0;
        return (
          <div key={i} style={{ position: "relative", width: 300, height: 400, borderRadius: 20, overflow: "hidden", opacity: appear, translate: `0 ${(1 - appear) * 40}px`, scale: chosen ? String(1 + pickT * 0.06) : String(1 - pickT * 0.04), boxShadow: chosen ? `0 0 0 ${pickT * 3}px ${BRAND}, 0 40px 80px -30px rgba(217,119,87,${pickT * 0.6})` : "0 0 0 1px rgba(255,255,255,0.08)", filter: !chosen ? `saturate(${1 - pickT * 0.5}) brightness(${1 - pickT * 0.25})` : undefined }}>
            <div style={{ position: "absolute", inset: 0, background: bg }} />
            <div style={{ position: "absolute", left: "18%", top: "26%", width: "64%", height: "48%", borderRadius: 18, background: "rgba(255,255,255,0.14)", border: "1px solid rgba(255,255,255,0.35)", boxShadow: "0 30px 60px -20px rgba(0,0,0,0.5)" }} />
            <div style={{ position: "absolute", left: 18, bottom: 16, fontFamily: MONO, fontSize: 15, color: "rgba(255,255,255,0.85)" }}>hero-0{i + 1}.png</div>
            {chosen ? (
              <div style={{ position: "absolute", right: 14, top: 14, width: 40, height: 40, borderRadius: 99, background: BRAND, color: "#151515", display: "grid", placeItems: "center", fontSize: 24, fontWeight: 800, scale: String(pickT) }}>✓</div>
            ) : null}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

/* ---------- 4. PDF rapor (Byte) ---------- */
const BARS = [
  { n: "pgvector", v: 0.62 },
  { n: "Qdrant", v: 0.88 },
  { n: "Chroma", v: 0.47 },
  { n: "LanceDB", v: 0.74 },
];
const Report: React.FC<{ t: number }> = ({ t }) => {
  const turn = kf(t, [0, 0.25], [1, 0], EASE_OUT);
  return (
    <AbsoluteFill style={{ background: "#2a2a28", display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 30 }}>
      <div style={{ width: 380, height: 500, background: "#fff", borderRadius: 6, opacity: 0.35, scale: "0.9" }} />
      <div style={{ width: 400, height: 520, background: "#fffdf8", borderRadius: 6, boxShadow: "0 30px 70px -20px rgba(0,0,0,0.6)", padding: "40px 40px", translate: `${turn * 260}px 0`, rotate: `${turn * 6}deg`, fontFamily: SERIF, color: "#191919" }}>
        <div style={{ fontFamily: MONO, fontSize: 13, color: BRAND, letterSpacing: "0.12em" }}>RESEARCH · PDF</div>
        <div style={{ fontSize: 32, fontWeight: 600, lineHeight: 1.1, marginTop: 12 }}>Vector database comparison</div>
        <div style={{ fontFamily: SANS, fontSize: 15, color: "#666", marginTop: 10 }}>Recall@10 on our docs set</div>
        <div style={{ marginTop: 30, display: "flex", flexDirection: "column", gap: 16 }}>
          {BARS.map((x, i) => {
            const g = kf(t, [0.25 + i * 0.07, 0.6 + i * 0.07], [0, 1], EASE_OUT);
            return (
              <div key={x.n} style={{ display: "flex", alignItems: "center", gap: 12, fontFamily: SANS, fontSize: 15 }}>
                <span style={{ width: 80, color: "#444" }}>{x.n}</span>
                <span style={{ flex: 1, height: 18, background: "#efece5", borderRadius: 4 }}>
                  <span style={{ display: "block", height: "100%", width: `${x.v * g * 100}%`, background: i === 1 ? BRAND : "#bdb7aa", borderRadius: 4 }} />
                </span>
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: 30, fontSize: 16, lineHeight: 1.5, color: "#333" }}>
          <b>Recommendation:</b> Qdrant. Best recall, simple to run locally.
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ---------- 5. Testler (Nova) ---------- */
const TESTS = [
  "onboarding › welcome renders",
  "onboarding › connect claude",
  "onboarding › pick a project",
  "session › survives restart",
  "e2e › first run on desktop",
  "e2e › first run on phone",
];
const Tests: React.FC<{ t: number }> = ({ t }) => {
  const n = Math.round(kf(t, [0.05, 0.75], [0, 48], (x) => x));
  const done = t > 0.76;
  return (
    <AbsoluteFill style={{ background: "#121212", padding: "36px 44px", fontFamily: MONO, fontSize: 21, color: C.text }}>
      <div style={{ color: C.dim }}>
        <span style={{ color: BRAND }}>❯</span> npm test
      </div>
      <div style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 10 }}>
        {TESTS.map((x, i) => {
          const on = n >= (i + 1) * 7;
          return (
            <div key={x} style={{ opacity: on ? 1 : 0.0, translate: `0 ${on ? 0 : 8}px` }}>
              <span style={{ color: C.green }}>✓</span> <span style={{ color: "#cfcdc6" }}>{x}</span>
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 44, bottom: 40, right: 44, display: "flex", alignItems: "center", gap: 18 }}>
        <span style={{ background: done ? C.green : "#2a2a28", color: done ? "#121212" : C.dim, padding: "6px 14px", borderRadius: 8, fontWeight: 600, scale: done ? String(1 + kf(t, [0.76, 0.8, 0.88], [0, 0.08, 0])) : "1" }}>
          {done ? "PASS" : "RUNS"}
        </span>
        <span style={{ fontSize: 26 }}>
          <span style={{ color: C.green, fontWeight: 600 }}>{n} passed</span>
          <span style={{ color: C.dim }}> · 0 failed</span>
        </span>
      </div>
    </AbsoluteFill>
  );
};

/* ---------- 6. Birleşen kod (Byte) ---------- */
const Merge: React.FC<{ t: number }> = ({ t }) => {
  const checks = kf(t, [0.05, 0.35], [0, 3], (x) => x);
  const merged = kf(t, [0.42, 0.52], [0, 1], EASE_OUT);
  return (
    <AbsoluteFill style={{ background: "#151515", padding: "38px 46px", fontFamily: SANS, color: C.text }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <span
          style={{
            padding: "7px 16px",
            borderRadius: 99,
            fontSize: 18,
            fontWeight: 600,
            background: merged > 0.5 ? C.purple : C.green,
            color: "#121212",
            scale: String(1 + kf(t, [0.42, 0.47, 0.56], [0, 0.12, 0])),
          }}
        >
          {merged > 0.5 ? "Merged" : "Open"}
        </span>
        <span style={{ fontSize: 30, fontWeight: 650, letterSpacing: "-0.02em" }}>feat: new onboarding flow</span>
        <span style={{ fontSize: 24, color: C.dim }}>#212</span>
      </div>
      <div style={{ marginTop: 10, fontSize: 18, color: C.dim }}>
        <span style={{ fontFamily: MONO, color: "#cfcdc6" }}>pixel/onboarding</span> → <span style={{ fontFamily: MONO, color: "#cfcdc6" }}>main</span> · 4 commits · +612 −48
      </div>
      <div style={{ marginTop: 30, borderRadius: 14, border: `1px solid ${C.line}`, overflow: "hidden" }}>
        {["Typecheck", "Unit tests · 48 passed", "Reviewed by Byte"].map((x, i) => {
          const ok = checks >= i + 1;
          return (
            <div key={x} style={{ display: "flex", alignItems: "center", gap: 14, padding: "16px 20px", borderTop: i ? `1px solid ${C.line}` : undefined, fontSize: 20 }}>
              <span style={{ width: 26, height: 26, borderRadius: 99, display: "grid", placeItems: "center", background: ok ? C.green : "transparent", border: ok ? "none" : "2px solid #555", color: "#121212", fontSize: 16, fontWeight: 800 }}>{ok ? "✓" : ""}</span>
              <span style={{ color: ok ? C.text : C.dim }}>{x}</span>
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 26, display: "flex", alignItems: "center", gap: 18 }}>
        <svg width={220} height={70} viewBox="0 0 220 70">
          <line x1={10} y1={50} x2={210} y2={50} stroke="#555" strokeWidth={4} />
          <path d={`M30 50 C 60 50, 60 18, 90 18 L ${90 + 60} 18 C 170 18, 170 50, 200 50`} fill="none" stroke={C.purple} strokeWidth={4} strokeDasharray={260} strokeDashoffset={260 * (1 - merged)} />
          {[30, 110, 200].map((x, i) => (
            <circle key={x} cx={x} cy={i === 1 ? 18 : 50} r={8} fill={i === 2 ? (merged > 0.9 ? C.purple : "#555") : i === 1 ? C.purple : "#888"} />
          ))}
        </svg>
        <span style={{ fontSize: 24, fontWeight: 600, color: C.purple, opacity: merged }}>Merged into main</span>
      </div>
    </AbsoluteFill>
  );
};

const PLANS: { title: string; who: string; face: string; what: string; C: React.FC<{ t: number }> }[] = [
  { title: "Onboarding · live preview", who: "Pixel", face: "running", what: "built it", C: Onboarding },
  { title: "mensyn.dev", who: "Bolt", face: "running2", what: "shipped the site", C: WebPage },
  { title: "Hero image · 3 options", who: "Luna", face: "thinking", what: "made these", C: Images },
  { title: "vector-db-comparison.pdf", who: "Byte", face: "waiting", what: "wrote the report", C: Report },
  { title: "Terminal · tests", who: "Nova", face: "running", what: "ran the tests", C: Tests },
  { title: "Pull request #212", who: "Byte", face: "running2", what: "reviewed & merged", C: Merge },
];

export const OutputsScene: React.FC = () => {
  const f = useCurrentFrame();
  const L = useLayout();
  const P = L.portrait;
  const w = P ? 980 : 1120;
  const h = P ? 760 : 720;
  const cx = P ? L.W / 2 : CAP_W + (L.W - CAP_W) / 2 + 10;
  const cy = P ? 1095 : L.H / 2;
  const enter = kf(f, [0, 12], [1, 0], EASE_OUT);
  return (
    <AbsoluteFill>
      <Backdrop />
      <UiLayer m={1} style={{ translate: `${enter * 420}px 0`, filter: enter > 0.02 ? `blur(${enter * 14}px)` : undefined }}>
        {PLANS.map((pl, i) => {
          const s0 = b(SHOTS[i]);
          const s1 = i + 1 < PLANS.length ? b(SHOTS[i + 1]) : b(OUT_LEN) + 30;
          if (f < s0 - 2 || f > s1 + 26) return null;
          // Açık renkli web sayfasına girip çıkarken geçiş uzar: ekran parlaklığı tek adımda sıçramasın.
          const lightIn = i === 1 || i === 2;
          const lightOut = i === 1;
          const inP = i === 0 ? 1 : kf(f, [s0 - 2, s0 + (lightIn ? 24 : 10)], [0, 1], lightIn ? EASE_IN_OUT : EASE_OUT);
          const outP = kf(f, [s1 - 2, s1 + (lightOut ? 24 : 10)], [0, 1], EASE_IN_OUT);
          const t = kf(f, [s0, s1], [0, 1], (x) => x);
          return (
            <div
              key={pl.title}
              style={{
                position: "absolute",
                left: cx - w / 2,
                top: cy - h / 2,
                opacity: inP * (1 - outP),
                translate: `0 ${(1 - inP) * 70 - outP * 70}px`,
                scale: String(0.94 + inP * 0.06 - outP * 0.04),
                zIndex: i,
              }}
            >
              <Frame title={pl.title} w={w} h={h} chip={<Chip who={pl.who} face={pl.face} what={pl.what} />}>
                <pl.C t={t} />
              </Frame>
            </div>
          );
        })}
      </UiLayer>
      <Caption
        label="03 · Output"
        lines={pick(P, ["Real work.", "*Shipped.*"], ["Real work,", "*shipped.*"])}
        start={b(0.4)}
        end={b(OUT_LEN - 0.8)}
        place="left"
        size={P ? 104 : 96}
      />
    </AbsoluteFill>
  );
};
