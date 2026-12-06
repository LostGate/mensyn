// Seslendirme çalıcısı: sunucudan gelen 24 kHz PCM16 parçaları tek bir AudioWorklet halka tamponunda
// kesintisiz çalınır. Eskiden her parça ayrı AudioBufferSourceNode'du; her sınırda tarayıcının yeniden
// örnekleyicisi sıfırlanıyor ve kesirli örnek kayması oluyordu → "cız cız". Burada yeniden örnekleme
// (Hermite) tek akış üzerinde durumlu yapılır; alt taşmada ses sönümlenir, yeniden başlarken rampa var.
// Ölçüm: docs/audio-crackle.md.

/** Çalmaya başlamadan önce biriken ses (ağ titremesine karşı). */
export const PRE_BUFFER_SECONDS = 0.06;

/**
 * Worklet kaynağı (düz JS; Blob URL ile yüklenir). Mesajlar: `{t:"pcm", veri:Int16Array}`,
 * `{t:"son"}` (tur bitti; tampon eşiğin altında da olsa sonuna kadar çal), `{t:"temizle"}` (kısa sönümle kes).
 * Worklet, çalınacak ses olup olmadığı değişince `{t:"dolu", dolu}` yollar.
 */
export const VOICE_RING_WORKLET = `class SesHalkasi extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const p = (o && o.processorOptions) || {};
    this.adim = (p.kaynakHizi || 24000) / sampleRate;
    this.onTampon = Math.round((p.kaynakHizi || 24000) * (p.onTamponSn || ${PRE_BUFFER_SECONDS}));
    this.kap = (p.kaynakHizi || 24000) * 120;
    this.h = new Float32Array(this.kap);
    this.bas = 0; this.n = 0; this.k = 0; this.onceki = 0;
    this.caliyor = false; this.son = false;
    this.kuyruk = 0; this.gir = 1;
    this.girAdim = 1 / Math.max(1, Math.round(sampleRate * 0.003));
    this.sonum = 0; this.yeni = 0; this.sonumToplam = Math.max(1, Math.round(sampleRate * 0.008));
    this.dolu = false;
    this.port.onmessage = (e) => this.mesaj(e.data);
  }
  mesaj(m) {
    if (m.t === "pcm") {
      const v = m.veri;
      if (this.n + v.length > this.kap) { const at = this.n + v.length - this.kap; this.bas = (this.bas + at) % this.kap; this.n -= at; }
      let y = (this.bas + this.n) % this.kap;
      for (let i = 0; i < v.length; i++) { this.h[y] = v[i] / 32768; if (++y === this.kap) y = 0; }
      this.n += v.length;
      if (this.sonum) this.yeni += v.length;
      this.son = false;
    } else if (m.t === "son") this.son = true;
    else if (m.t === "temizle") { if (this.caliyor || this.n) { this.sonum = this.sonumToplam; this.yeni = 0; } this.son = false; }
  }
  // Tampon biterken eksik örnekler son örnekle doldurulur (sıfıra ani düşüş olmasın).
  al(i) { return this.n ? this.h[(this.bas + Math.min(i, this.n - 1)) % this.kap] : 0; }
  // Sönüm bitti: temizlemeden önceki ses atılır, sonra gelen (yeni tur) kalır.
  sifirla() {
    const kalan = Math.min(this.yeni, this.n);
    this.bas = (this.bas + this.n - kalan) % this.kap; this.n = kalan; this.yeni = 0;
    this.k = 0; this.onceki = 0; this.caliyor = false; if (!kalan) this.son = false;
  }
  process(_g, cikis) {
    const c = cikis[0][0];
    for (let j = 0; j < c.length; j++) {
      if (!this.caliyor && this.n > 0 && (this.n >= this.onTampon || this.son) && !this.sonum) { this.caliyor = true; this.gir = 0; }
      if (this.caliyor && this.n < 3 && !this.son) this.caliyor = false; // alt taşma
      let y;
      if (this.caliyor) {
        const x0 = this.al(0), x1 = this.al(1), x2 = this.al(2), xm = this.onceki, t = this.k;
        // 4 noktalı Hermite ara değerleme
        const c1 = 0.5 * (x1 - xm), c2 = xm - 2.5 * x0 + 2 * x1 - 0.5 * x2, c3 = 0.5 * (x2 - xm) + 1.5 * (x0 - x1);
        y = ((c3 * t + c2) * t + c1) * t + x0;
        this.k += this.adim;
        while (this.k >= 1 && this.n > 0) { this.k -= 1; this.onceki = this.h[this.bas]; this.bas = (this.bas + 1) % this.kap; this.n--; }
        if (this.n === 0) { this.caliyor = false; this.son = false; this.k = 0; this.onceki = 0; }
        if (this.gir < 1) { y = y * this.gir + this.kuyruk * (1 - this.gir); this.gir += this.girAdim; }
      } else {
        // Sessizlikte son değer yumuşakça sıfıra iner (basamak = tık).
        y = Math.abs(this.kuyruk) < 1e-5 ? 0 : this.kuyruk * 0.995;
      }
      if (this.sonum) {
        y *= this.sonum / this.sonumToplam;
        if (--this.sonum === 0) { this.sifirla(); y = 0; }
      }
      this.kuyruk = y;
      c[j] = y;
    }
    for (let k = 1; k < cikis[0].length; k++) cikis[0][k].set(c);
    // Çalınacak ses var mı: değişince bildirilir (istemci tahmin yerine buna da bakar).
    // Alt taşmada kalan birkaç örnek (ön tampon dolmadan) çalınacak ses sayılmaz.
    const dolu = this.caliyor || this.sonum > 0 || (this.n > 0 && (this.son || this.n >= this.onTampon));
    if (dolu !== this.dolu) { this.dolu = dolu; this.port.postMessage({ t: "dolu", dolu }); }
    return true;
  }
}
registerProcessor("ses-halkasi", SesHalkasi);
`;
