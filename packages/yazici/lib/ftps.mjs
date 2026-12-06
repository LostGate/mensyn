// En küçük örtük (implicit) FTPS istemcisi: Bambu yazıcısının SD kartı (990, pasif kip).
// baglan(host, port, { oturum }) bağlı soket döndürür; gerçekte tls, testte düz net.

/** "227 Entering Passive Mode (h1,h2,h3,h4,p1,p2)" → port. Adres yerine kontrol bağlantısının adresi kullanılır. */
export function pasvPort(line) {
  const m = /\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/.exec(line);
  if (!m) throw new Error(`PASV yanıtı anlaşılamadı: ${line}`);
  return Number(m[5]) * 256 + Number(m[6]);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Unix tarzı LIST satırlarını ayrıştırır (vsftpd). */
export function resolveList(text, now = new Date()) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m =
      /^([d-])[rwxs-]{9}\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\w{3})\s+(\d{1,2})\s+(\d{1,2}:\d{2}|\d{4})\s+(.+)$/.exec(
        line,
      );
    if (!m) continue;
    const [, type, size, month, day, timeOrYear, name] = m;
    const a = MONTHS.indexOf(month);
    let date = null;
    if (a >= 0) {
      if (timeOrYear.includes(":")) {
        const [s, d] = timeOrYear.split(":").map(Number);
        const t = new Date(Date.UTC(now.getUTCFullYear(), a, Number(day), s, d));
        // Saatli satırlar son 6 ay içindir; gelecekte kalıyorsa geçen yıl.
        if (t.getTime() > now.getTime() + 86_400_000) t.setUTCFullYear(t.getUTCFullYear() - 1);
        date = t;
      } else date = new Date(Date.UTC(Number(timeOrYear), a, Number(day)));
    }
    if (name === "." || name === "..") continue;
    out.push({ ad: name, klasor: type === "d", size: Number(size), date });
  }
  return out;
}

export class Ftps {
  constructor(connect, host, port = 990) {
    this.connect = connect;
    this.host = host;
    this.port = port;
    this.bekleyenler = [];
    this.yanitlar = [];
    this.buffer = "";
    this.cok = null;
  }

  async open(user, password) {
    this.socket = await this.connect(this.host, this.port, {});
    this.socket.setEncoding("utf8");
    this.socket.on("data", (d) => this.#oku(d));
    this.socket.on("error", (e) => this.#hata(e));
    this.socket.on("close", () => this.#hata(new Error("FTPS bağlantısı kapandı")));
    this.#bekle(await this.#yanit(), 220);
    this.#bekle(await this.komut(`USER ${user}`), 331);
    const pass = await this.komut(`PASS ${password}`);
    if (pass.kod === 530) throw new Error("FTPS reddetti: erişim kodu yanlış");
    this.#bekle(pass, 230);
    this.#bekle(await this.komut("PBSZ 0"), 200);
    this.#bekle(await this.komut("PROT P"), 200);
    this.#bekle(await this.komut("TYPE I"), 200);
  }

  #oku(d) {
    this.buffer += d;
    let i;
    while ((i = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, i).replace(/\r$/, "");
      this.buffer = this.buffer.slice(i + 1);
      // Çok satırlı yanıt: "123-..." ile başlar, "123 ..." ile biter.
      if (this.cok) {
        this.cok.metin += `\n${line}`;
        if (line.startsWith(`${this.cok.kod} `)) {
          const y = this.cok;
          this.cok = null;
          this.#ver(y);
        }
        continue;
      }
      const m = /^(\d{3})([ -])/.exec(line);
      if (!m) continue;
      const y = { kod: Number(m[1]), metin: line };
      if (m[2] === "-") this.cok = y;
      else this.#ver(y);
    }
  }

  #ver(y) {
    const b = this.bekleyenler.shift();
    if (b) b.resolve(y);
    else this.yanitlar.push(y);
  }

  #hata(e) {
    for (const b of this.bekleyenler.splice(0)) b.reject(e);
  }

  #yanit() {
    const y = this.yanitlar.shift();
    if (y) return Promise.resolve(y);
    return new Promise((resolve, reject) => this.bekleyenler.push({ resolve, reject }));
  }

  #bekle(y, ...codes) {
    if (!codes.includes(y.kod)) throw new Error(`FTPS beklenmeyen yanıt: ${y.metin}`);
    return y;
  }

  komut(line) {
    this.socket.write(`${line}\r\n`);
    return this.#yanit();
  }

  /** Veri bağlantısı: PASV, TLS oturumu yeniden kullanılarak (vsftpd bunu ister). */
  async #veri() {
    const port = pasvPort(this.#bekle(await this.komut("PASV"), 227).metin);
    return this.connect(this.host, port, { session: this.socket.getSession?.() });
  }

  async list(path = "/") {
    const data = await this.#veri();
    const parts = [];
    const done = new Promise((r) => data.on("close", r));
    data.on("data", (p) => parts.push(Buffer.from(p)));
    this.#bekle(await this.komut(`LIST ${path}`), 125, 150);
    await done;
    this.#bekle(await this.#yanit(), 226);
    return resolveList(Buffer.concat(parts).toString("utf8"));
  }

  async download(path) {
    const data = await this.#veri();
    const parts = [];
    const done = new Promise((r) => data.on("close", r));
    data.on("data", (p) => parts.push(Buffer.from(p)));
    this.#bekle(await this.komut(`RETR ${path}`), 125, 150);
    await done;
    this.#bekle(await this.#yanit(), 226);
    return Buffer.concat(parts);
  }

  async load(path, content) {
    const data = await this.#veri();
    const done = new Promise((r) => data.on("close", r));
    this.#bekle(await this.komut(`STOR ${path}`), 125, 150);
    data.end(content);
    await done;
    this.#bekle(await this.#yanit(), 226);
  }

  async close() {
    try {
      await this.komut("QUIT");
    } catch {
      // zaten kapanmış olabilir
    }
    this.socket.destroy();
  }
}
