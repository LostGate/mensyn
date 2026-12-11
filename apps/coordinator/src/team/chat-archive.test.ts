// Sohbet arşivi: ekran penceresi son mesajlar, özetlenen eski kısım diske taşınır (kayıp ve tekrar yok),
// "Eski mesajlar" sayfaları veritabanından arşive kesintisiz geriye gider.
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listChatItems, openDatabase, upsertChatItem, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { windowStart, type ChatItem } from "@workspace/shared";
import { readArchive, archivePath, moveArchive, oldPage, lastWindow } from "./chat-archive";

/** i. dakikanın zamanı (sıralı, karşılaştırılabilir ISO). */
const z = (i: number) => new Date(Date.UTC(2026, 9, 1, 0, i)).toISOString();

/** n tur: kullanıcı, 2 araç satırı, asistan (tur başına 2 mesaj, 4 öğe). */
function chat(db: Db, n: number, project: string | null = null): ChatItem[] {
  const items: ChatItem[] = [];
  // öğe kimliği tüm oturumlarda tekil
  const on = project ? `${project}-` : "";
  for (let i = 0; i < n; i++) {
    items.push(
      { id: `${on}k${i}`, at: z(i), kind: "kullanici", text: `soru ${i}` },
      { id: `${on}r${i}a`, at: z(i), kind: "arac", name: "Read", summary: "a.ts", text: "" },
      { id: `${on}r${i}b`, at: z(i), kind: "arac", name: "Bash", summary: "ls", text: "" },
      { id: `${on}a${i}`, at: z(i), kind: "asistan", text: `cevap ${i}`, done: true },
    );
  }
  for (const o of items) upsertChatItem(db, o, project);
  return items;
}

const identity = (l: ChatItem[]) => l.map((o) => o.id);
const messageCount = (l: ChatItem[]) => l.filter((o) => o.kind !== "arac").length;

describe("pencereBasi", () => {
  it("son n mesajın başı; araç satırları sayılmaz, pencere mesajla başlar", () => {
    const l = [
      { kind: "kullanici" },
      { kind: "arac" },
      { kind: "asistan" },
      { kind: "arac" },
      { kind: "kullanici" },
      { kind: "asistan" },
    ];
    expect(windowStart(l, 2)).toBe(4);
    expect(windowStart(l, 3)).toBe(2);
    expect(windowStart(l, 10)).toBe(0);
    expect(windowStart([], 5)).toBe(0);
  });
});

describe("sohbet arşivi", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let archive: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-arsiv-"));
    const o = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = o.db;
    close = () => o.sqlite.close();
    archive = archivePath(join(dir, "koordinator"), null);
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("pencere: son 30 mesaj (araçlarıyla), öncesi varsa hasOlder; kısa sohbet tamamı", () => {
    const all = chat(db, 40);
    const p = lastWindow(db, null, archive, 30);
    expect(messageCount(p.items)).toBe(30);
    expect(p.items[0]!.kind).not.toBe("arac");
    expect(identity(p.items)).toEqual(identity(all.slice(-p.items.length)));
    expect(p.hasOlder).toBe(true);

    const short = mkdtempSync(join(tmpdir(), "ws-arsiv-kisa-"));
    const k = openDatabase({
      path: join(short, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    chat(k.db, 3);
    expect(lastWindow(k.db, null, archive, 30)).toMatchObject({ hasOlder: false });
    expect(lastWindow(k.db, null, archive, 30).items).toHaveLength(12);
    k.sqlite.close();
    rmSync(short, { recursive: true, force: true });
  });

  it("taşıma: yalnız özetin kapsadığı ve pencereden önceki kısım diske gider; hiçbir öğe kaybolmaz", () => {
    const all = chat(db, 100);
    // özet 60. tura kadar: 0..60 arşive, pencere (son 30 mesaj = 85..99) zaten sonra
    const n = moveArchive(db, null, archive, z(60), 30);
    expect(n).toBe(61 * 4);
    const a = readArchive(archive);
    const remaining = listChatItems(db, 10_000, null);
    expect(identity([...a, ...remaining])).toEqual(identity(all));
    expect(a.at(-1)!.id).toBe("a60");
    // ikinci çağrı bir şey taşımaz; dosya satırları JSON ve projeyi taşır
    expect(moveArchive(db, null, archive, z(60), 30)).toBe(0);
    const first = JSON.parse(readFileSync(archive, "utf8").split("\n")[0]!) as Record<
      string,
      unknown
    >;
    expect(first).toMatchObject({ project: null, item: { id: "k0" } });
    expect(typeof first.seq).toBe("number");
  });

  it("alan 12 öncesi arşiv satırını ({ seq, proje, oge }, Türkçe öğe alanları) okur", () => {
    mkdirSync(dirname(archive), { recursive: true });
    writeFileSync(
      archive,
      `${JSON.stringify({ seq: 1, proje: null, oge: { id: "e1", tur: "kullanici", zaman: "2026-12-01T10:00:00.000Z", metin: "eski" } })}
`,
    );
    const [item] = readArchive(archive) as unknown as Record<string, unknown>[];
    expect(item).toMatchObject({ id: "e1", text: "eski" });
    expect(item).not.toHaveProperty("metin");
  });

  it("taşıma ekran penceresine dokunmaz; özet sona kadar olsa da son 30 mesaj veritabanında kalır", () => {
    chat(db, 50);
    moveArchive(db, null, archive, z(99), 30);
    const remaining = listChatItems(db, 10_000, null);
    expect(messageCount(remaining)).toBe(30);
    expect(lastWindow(db, null, archive, 30)).toMatchObject({ hasOlder: true });
  });

  it("kapanmamış öğe (cevap bekleyen soru) ve sonrası taşınmaz", () => {
    chat(db, 40);
    upsertChatItem(db, {
      id: "a5",
      at: z(5),
      kind: "soru",
      text: "Hangisi?",
      questions: [],
      status: "bekliyor",
    });
    moveArchive(db, null, archive, z(30), 30);
    expect(readArchive(archive).at(-1)!.id).toBe("r5b");
  });

  it("eski sayfalar: veritabanından arşive kesintisiz geri gider, her öğe bir kez, sırası korunur", () => {
    const all = chat(db, 100);
    moveArchive(db, null, archive, z(60), 30);
    let screen = lastWindow(db, null, archive, 30);
    let visible = screen.items;
    let oldExists = screen.hasOlder;
    let turn = 0;
    while (oldExists) {
      const s = oldPage(db, null, archive, visible[0]!.id, 50);
      expect(s.items.length).toBeGreaterThan(0);
      expect(messageCount(s.items)).toBeLessThanOrEqual(50);
      visible = [...s.items, ...visible];
      oldExists = s.hasOlder;
      if (++turn > 20) throw new Error("bitmedi");
    }
    expect(identity(visible)).toEqual(identity(all));
    screen = lastWindow(db, null, archive, 30);
    expect(screen.hasOlder).toBe(true);
    // bilinmeyen kimlik: boş sayfa
    expect(oldPage(db, null, archive, "yok", 50)).toEqual({ items: [], hasOlder: false });
  });

  it("taşıma yarıda kalsa (dosyaya yazıldı, satır silinmedi) tekrar eden öğe bir kez görünür", () => {
    const all = chat(db, 60);
    moveArchive(db, null, archive, z(10), 30);
    // k11..a11 hem arşivde hem veritabanında
    for (const o of all.slice(44, 48))
      appendFileSync(archive, `${JSON.stringify({ seq: 0, proje: null, oge: o })}\n`);
    let visible = lastWindow(db, null, archive, 30).items;
    for (let i = 0; i < 10; i++) {
      const s = oldPage(db, null, archive, visible[0]!.id, 50);
      visible = [...s.items, ...visible];
      if (!s.hasOlder) break;
    }
    expect(identity(visible)).toEqual(identity(all));
  });

  it("projeler ayrı: proje sohbeti genel arşive karışmaz", () => {
    chat(db, 40, "robot-projesi");
    chat(db, 40);
    const robot = archivePath(join(dir, "koordinator"), "robot-projesi");
    expect(robot).toMatch(/robot-projesi\.jsonl$/);
    moveArchive(db, "robot-projesi", robot, z(99), 30);
    expect(readArchive(archive)).toEqual([]);
    expect(listChatItems(db, 10_000, null)).toHaveLength(160);
    expect(messageCount(listChatItems(db, 10_000, "robot-projesi"))).toBe(30);
  });
});
