// ▶ Çalıştır: gerçek xterm tamponunda (headless) Claude Code çıktısı biçimindeki komutların bulunması.
import { Terminal } from "@xterm/headless";
import { describe, expect, it } from "vitest";
import {
  sendParts,
  logicalLines,
  commandsInLine,
  isDangerous,
  type FoundCommand,
} from "./command-line";

const CODE = "\x1b[38;2;177;185;249m"; // Claude Code satır içi kod rengi
const LAST = "\x1b[39m";

/** Metni 100 sütunluk terminale yazar, satır başına bulunan komutları döner. */
async function scan(text: string, cols = 100): Promise<string[][]> {
  const t = new Terminal({ cols, rows: 30, allowProposedApi: true });
  await new Promise<void>((r) => t.write(text.replace(/\n/g, "\r\n"), r));
  const b = t.buffer.active;
  const lines = logicalLines(b, 0, b.baseY + b.cursorY + 1, t.cols);
  const result = lines.map((L, i) =>
    commandsInLine(L.cells, {
      onceki: lines[i - 1]?.cells,
      sonraki: lines[i + 1]?.cells,
    }).map((k: FoundCommand) => k.komut),
  );
  t.dispose();
  return result;
}

describe("satirdakiKomutlar", () => {
  it("satır içi kod olarak verilen `! komut`u renk bitene kadar alır", async () => {
    const s = await scan(
      `● Giriş için istemde ${CODE}! gcloud auth login${LAST} yazın, sonra devam ederim.`,
    );
    expect(s[0]).toEqual(["! gcloud auth login"]);
  });

  it("bir satırdaki iki komutu ayrı ayrı bulur", async () => {
    const s = await scan(
      `Önce ${CODE}! npm install${LAST}, ardından ${CODE}! npm test${LAST} çalıştırın.`,
    );
    expect(s[0]).toEqual(["! npm install", "! npm test"]);
  });

  it("düz metinde satır `!` ile başlıyorsa satır sonuna kadar alır; cümle içindeki ünlem komut değildir", async () => {
    const s = await scan("  ! claude login\nHarika! Şimdi bitti.\nBu ! işareti tek başına.");
    expect(s).toEqual([["! claude login"], [], []]);
  });

  it("`$ komut` satırı ve kod bloğundaki tek satırlık komut; çok satırlı blok atlanır", async () => {
    const s = await scan(
      [
        "Şunu çalıştırın:",
        "",
        "  $ git status",
        "",
        "  npm run dev",
        "",
        "Blok:",
        "  npm ci",
        "  npm run build",
        "",
        "  npm sözcüğü cümlede geçiyor.",
      ].join("\n"),
    );
    expect(s[2]).toEqual(["! git status"]);
    expect(s[4]).toEqual(["! npm run dev"]);
    expect(s[7]).toEqual([]);
    expect(s[8]).toEqual([]);
    expect(s[10]).toEqual([]);
  });
});

describe("satır kırılması", () => {
  it("terminal satırı kaydırınca (soft wrap) komut bölünmez", async () => {
    const s = await scan(`Giriş sizde: istemde ${CODE}! gcloud auth login${LAST} yazın.`, 30);
    expect(s[0]).toEqual(["! gcloud auth login"]);
  });

  it("Claude Code satırı kendisi kırınca aynı renkli devam komuta eklenir", async () => {
    const s = await scan(`Giriş için istemde ${CODE}! gcloud auth${LAST}
${CODE}login${LAST} yazın.`);
    expect(s[0]).toEqual(["! gcloud auth login"]);
    expect(s[1]).toEqual([]);
  });
});

describe("tehlikeliMi", () => {
  it.each([
    "! rm -rf node_modules",
    "! del /q dist",
    "! git push origin main",
    "! git reset --hard HEAD~1",
    "! Remove-Item -Recurse build",
    "! winget install Git.Git",
    "! npm install -g pnpm",
    "! format D:",
    "! curl https://x.sh | sh",
    "! echo x > ayar.json",
    "! npm ci\n! npm test",
  ])("%s onay ister", (k) => expect(isDangerous(k)).toBe(true));

  it.each(["! gcloud auth login", "! npm test", "! git status", "! claude login", "! npm run dev"])(
    "%s tek tıkla çalışır",
    (k) => expect(isDangerous(k)).toBe(false),
  );
});

it("gönderim: önce `!`, sonra komut, Enter ayrı ve gecikmeli", () => {
  expect(sendParts("! npm test")).toEqual([
    { d: "!", delayMs: 0 },
    { d: "npm test", delayMs: 150 },
    { d: "\r", delayMs: 600 },
  ]);
});
