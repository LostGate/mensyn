// yazici: MQTT ve FTPS istemcileri sahte sunucularla (düz TCP) uçtan uca; baskı komutu ve ayarlar.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error: .mjs modülü, tip bildirimi yok
import * as bambu from "./lib/bambu.mjs";
// @ts-expect-error: .mjs modülü, tip bildirimi yok
import { Ftps, resolveList, pasvPort } from "./lib/ftps.mjs";
// @ts-expect-error: .mjs modülü, tip bildirimi yok
import { mqttConnect, packetSplitter, publishPacket } from "./lib/mqtt.mjs";

const servers: net.Server[] = [];
const listen = (s: net.Server) =>
  new Promise<number>((r) => {
    servers.push(s);
    s.listen(0, "127.0.0.1", () => r((s.address() as net.AddressInfo).port));
  });
const netConnect = (host: string, port: number) =>
  new Promise<net.Socket>((r, j) => {
    const s = net.connect(port, host, () => r(s));
    s.once("error", j);
  });

afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

/** Sahte Bambu MQTT aracısı: CONNACK, SUBACK; pushall'a durum, project_file'a kayıt. */
async function fakeMqtt(code: string, incoming: string[]) {
  return listen(
    net.createServer((c) => {
      c.on(
        "data",
        packetSplitter((b0: number, body: Buffer) => {
          const type = b0 >> 4;
          if (type === 1) {
            // CONNECT yükü: 10 bayt değişken başlıktan sonra clientId, kullanıcı, parola.
            let o = 10;
            const read = () => {
              const l = body.readUInt16BE(o);
              o += 2 + l;
              return body.subarray(o - l, o).toString();
            };
            read();
            const user = read();
            const password = read();
            c.write(Buffer.from([0x20, 2, 0, user === "bblp" && password === code ? 0 : 5]));
          } else if (type === 8) c.write(Buffer.from([0x90, 3, 0, 1, 0]));
          else if (type === 3) {
            const l = body.readUInt16BE(0);
            const data = body.subarray(2 + l).toString();
            incoming.push(data);
            if (data.includes("pushall"))
              c.write(
                publishPacket(
                  "device/SERI1/report",
                  JSON.stringify({
                    print: {
                      command: "push_status",
                      gcode_state: "FINISH",
                      gcode_file: "/data/Metadata/plate_1.gcode",
                      subtask_name: "kol-parca",
                      mc_percent: 100,
                      nozzle_temper: 30.2,
                      bed_temper: 25,
                      ams: {
                        ams: [{ tray: [{ id: "0", tray_type: "PLA", tray_color: "FF0000FF" }] }],
                      },
                    },
                  }),
                ),
              );
          }
        }),
      );
    }),
  );
}

/** Sahte vsftpd: USER/PASS/PBSZ/PROT/TYPE/PASV/LIST/RETR/STOR/QUIT. */
async function fakeFtp(files: Map<string, Buffer>) {
  let dataSocket: Promise<net.Socket> | null = null;
  return listen(
    net.createServer((c) => {
      c.write("220 Bambu FTP\r\n");
      let buffer = "";
      c.on("data", async (d) => {
        buffer += d.toString();
        let i;
        while ((i = buffer.indexOf("\r\n")) >= 0) {
          const [cmd, ...arg] = buffer.slice(0, i).split(" ");
          buffer = buffer.slice(i + 2);
          const path = arg.join(" ");
          if (cmd === "USER") c.write("331 Parola\r\n");
          else if (cmd === "PASS") c.write(path === "12345678" ? "230 Tamam\r\n" : "530 Hayır\r\n");
          else if (["PBSZ", "PROT", "TYPE"].includes(cmd!)) c.write("200 Tamam\r\n");
          else if (cmd === "PASV") {
            const srv = net.createServer();
            dataSocket = new Promise((r) => srv.once("connection", (s) => (srv.close(), r(s))));
            const p = await listen(srv);
            c.write(`227 Entering Passive Mode (10,0,0,9,${p >> 8},${p & 255})\r\n`);
          } else if (cmd === "LIST") {
            const s = await dataSocket!;
            c.write("150 Liste\r\n");
            const lines = [...files.keys()]
              .filter(
                (k) =>
                  k.startsWith(path === "/" ? "/" : `${path}/`) &&
                  !k.slice(path.length + 1).includes("/"),
              )
              .map(
                (k) =>
                  `-rw-r--r-- 1 root root ${files.get(k)!.length} Sep 27 18:0${k.length % 10} ${k.split("/").pop()}`,
              );
            s.end(
              `drwxr-xr-x 2 root root 0 Sep 20 10:00 cache\r\n${lines.join("\r\n")}\r\n`,
              () => c.write("226 Bitti\r\n"),
            );
          } else if (cmd === "RETR") {
            const s = await dataSocket!;
            c.write("150 Gönderiliyor\r\n");
            s.end(files.get(path), () => c.write("226 Bitti\r\n"));
          } else if (cmd === "STOR") {
            const s = await dataSocket!;
            const parts: Buffer[] = [];
            s.on("data", (p) => parts.push(p));
            s.on("end", () => {
              files.set(path, Buffer.concat(parts));
              c.write("226 Alındı\r\n");
            });
            c.write("150 Hazır\r\n");
          } else if (cmd === "QUIT") c.end("221 Güle güle\r\n");
        }
      });
    }),
  );
}

describe("yazici", () => {
  it("MQTT: bağlanır, abone olur, durum raporunu alır; yanlış kodu açıkça söyler", async () => {
    const incoming: string[] = [];
    const port = await fakeMqtt("12345678", incoming);
    const messages: string[] = [];
    const client = await mqttConnect(await netConnect("127.0.0.1", port), {
      clientId: "test",
      username: "bblp",
      password: "12345678",
      subscription: "device/SERI1/report",
      onMessage: (_k: string, v: string) => messages.push(v),
    });
    client.publish("device/SERI1/request", bambu.PUSHALL);
    await new Promise((r) => setTimeout(r, 200));
    client.close();
    expect(incoming[0]).toContain("pushall");
    const o = bambu.statusSummary(JSON.parse(messages[0]!).print);
    expect(o).toMatchObject({ durumTr: "bitti", is: "kol-parca", nozul: 30, yuzde: 100 });
    expect(o.ams).toEqual([{ yuva: 0, tur: "PLA", renk: "#FF0000", ad: null }]);

    await expect(
      mqttConnect(await netConnect("127.0.0.1", port), {
        clientId: "t2",
        username: "bblp",
        password: "yanlis",
        subscription: "x",
      }),
    ).rejects.toThrow("erişim kodu yanlış");
  });

  it("FTPS: listeler, indirir, yükler; PASV adresi yerine yazıcının adresini kullanır", async () => {
    const files = new Map([
      ["/kol-parca.gcode.3mf", Buffer.from("eski baskı")],
      ["/cache/deneme.3mf", Buffer.from("x")],
    ]);
    const port = await fakeFtp(files);
    const f = new Ftps(netConnect, "127.0.0.1", port);
    await f.open("bblp", "12345678");
    const list = await f.list("/");
    expect(list.map((d: { ad: string }) => d.ad)).toEqual(["cache", "kol-parca.gcode.3mf"]);
    expect(list[1]).toMatchObject({ klasor: false, size: 11 });
    expect((await f.download("/kol-parca.gcode.3mf")).toString()).toBe("eski baskı");
    await f.load("/yeni.3mf", Buffer.from("yeni"));
    expect(files.get("/yeni.3mf")?.toString()).toBe("yeni");
    await f.close();

    const wrong = new Ftps(netConnect, "127.0.0.1", port);
    await expect(wrong.open("bblp", "0000")).rejects.toThrow("erişim kodu yanlış");
  });

  it("LIST ve PASV ayrıştırma", () => {
    expect(pasvPort("227 Entering Passive Mode (192,168,1,5,195,80)")).toBe(50000);
    const [d] = resolveList(
      "-rw-r--r--    1 root     root       2048 Mar 03 09:15 a b.3mf\n",
      new Date("2026-02-01T00:00:00Z"),
    );
    expect(d).toMatchObject({ ad: "a b.3mf", size: 2048 });
    expect(d.date.toISOString()).toBe("2025-03-03T09:15:00.000Z");
  });

  it("baskı komutu, SD adı, dilimleme argümanları", () => {
    const k = JSON.parse(
      bambu.printCommand({ dosya: "kol.gcode.3mf", plate: 2, ams: [1, 3] }),
    ).print;
    expect(k).toMatchObject({
      command: "project_file",
      param: "Metadata/plate_2.gcode",
      url: "ftp:///kol.gcode.3mf",
      subtask_name: "kol",
      use_ams: true,
      ams_mapping: [1, 3],
    });
    expect(JSON.parse(bambu.printCommand({ dosya: "a.3mf", ams: null })).print.use_ams).toBe(false);
    expect(bambu.sdName("Kol Parçası (v2).gcode.3mf")).toBe("Kol_Parcasi_v2_.gcode.3mf");
    const a = bambu.sliceArguments({
      model: "C:\\m\\kol.stl",
      output: "C:\\c\\kol.gcode.3mf",
      makine: "m.json",
      processProfile: "i.json",
      filaments: ["f.json"],
    });
    expect(a).toEqual([
      "--slice",
      "0",
      "--load-settings",
      "m.json;i.json",
      "--load-filaments",
      "f.json",
      "--outputdir",
      "C:\\c",
      "--export-3mf",
      "kol.gcode.3mf",
      "C:\\m\\kol.stl",
    ]);
  });

  it("ayarlar .env'den okunur; CLI eksikleri söyler, kodu yazmaz, gonder onaysız başlatmaz", () => {
    const root = mkdtempSync(join(tmpdir(), "yazici-"));
    try {
      mkdirSync(join(root, "sistem"));
      writeFileSync(
        join(root, "sistem", ".env"),
        "\uFEFFBAMBU_IP=192.168.1.50\nBAMBU_SERIAL=01P00A000000000 # yorum\nBAMBU_ACCESS_CODE='gizli123'\n",
      );
      expect(bambu.settings({ WORKSPACE_ROOT: root })).toMatchObject({
        ip: "192.168.1.50",
        series: "01P00A000000000",
        kod: "gizli123",
      });
      const idle = mkdtempSync(join(tmpdir(), "yazici-bos-"));
      const cli = (...a: string[]) =>
        spawnSync(process.execPath, [join(__dirname, "cli.mjs"), ...a], {
          windowsHide: true,
          encoding: "utf8",
          env: {
            ...process.env,
            WORKSPACE_ROOT: idle,
            BAMBU_IP: "",
            BAMBU_SERIAL: "",
            BAMBU_ACCESS_CODE: "",
          },
        });
      const d = cli("durum");
      expect(d.status).toBe(1);
      expect(d.stderr).toContain("BAMBU_IP, BAMBU_SERIAL, BAMBU_ACCESS_CODE");
      const model = join(idle, "kol.gcode.3mf");
      writeFileSync(model, "x");
      expect(cli("gonder", model).stderr).toContain("--ams");
      const g = cli("gonder", model, "--ams", "0");
      expect(g.status).toBe(2);
      expect(g.stdout).toContain("BAŞLATILMADI");
      rmSync(idle, { recursive: true, force: true });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
