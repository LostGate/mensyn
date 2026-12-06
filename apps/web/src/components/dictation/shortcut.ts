// Dikte kısayolu: Ctrl+Shift+Boşluk. Basılı tutup bırakınca (≥ BASILI_TUT_MS) kayıt biter (bas-konuş);
// kısa basış kaydı açık bırakır, sonraki basış ya da Esc bitirir. Yazmayla çakışmaz (değiştirici tuşlu).

export const PRESS_HOLD_MS = 350;

export function isDictationShortcut(
  e: Pick<KeyboardEvent, "ctrlKey" | "shiftKey" | "altKey" | "metaKey" | "code">,
): boolean {
  return e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === "Space";
}

export type ShortcutDecision = "basla" | "bitir" | null;

/** Tuş olaylarını kayıt kararına çevirir (durum makinesi; zaman dışarıdan verilir). */
export class PressHoldDecision {
  private pressed: number | null = null;

  /** Kısayol basıldı (tekrar olayları hariç). `kayitta`: kayıt açık ya da hazırlanıyor. */
  bas(now: number, isRecording: boolean): ShortcutDecision {
    if (isRecording) {
      this.pressed = null;
      return "bitir";
    }
    this.pressed = now;
    return "basla";
  }

  /** Boşluk bırakıldı ya da pencere odağı gitti. */
  release(now: number): ShortcutDecision {
    const t = this.pressed;
    this.pressed = null;
    if (t === null) return null;
    return now - t >= PRESS_HOLD_MS ? "bitir" : null;
  }

  /** Basılı tutma sürüyor mu (kısayol başlattı, henüz bırakılmadı). */
  get tutuluyor(): boolean {
    return this.pressed !== null;
  }
}
