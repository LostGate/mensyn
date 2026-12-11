// Kablo uyumu (alan 12): terminal sunucusu canlı güncellemede ve geri almada koordinatörden farklı sürümde
// kalabilir. 2026-12-05: yeni sunucu üyeleri eski kopyada `acik` adıyla yolladı (kabloda eski ad `open`dı),
// geri alınan eski koordinatör altı terminali de kapalı gördü; terminal çerçevesi yalnız `open` yolladı,
// ekip kontrolü `acik` beklediği için güncelleme geri alındı.
import { describe, expect, it } from "vitest";
import { withBothKeys, withNewKeys } from "@workspace/shared";
import { STATUS_WIRE_KEYS } from "./terminal-server";
import { statusFrame } from "./terminals";

const status = {
  t: "durum",
  commit: "x",
  pid: 1,
  members: [
    {
      id: "calisan1",
      open: true,
      busy: false,
      lastOutputAt: 5,
      action: { kind: "onay", time: "z" },
    },
  ],
  messages: [{ id: "m1", sender: "calisan1", recipient: "koordinator", time: "z" }],
  adresler: [],
};

describe("terminal sunucusu durum kablosu", () => {
  it("eski koordinatörün okuduğu kopyada üye açıklığı `open` adıyla kalır", () => {
    const wire = withBothKeys<Record<string, unknown>>(status, STATUS_WIRE_KEYS);
    const old = (wire.uyeler as Record<string, unknown>[])[0]!;
    expect(old.open).toBe(true);
    expect(old).not.toHaveProperty("acik");
    expect(old.eylem).toEqual({ tur: "onay", zaman: "z" });
    expect((wire.mesajlar as Record<string, unknown>[])[0]).toMatchObject({
      kimden: "calisan1",
      kime: "koordinator",
    });
    expect((wire.members as Record<string, unknown>[])[0]).toMatchObject({ open: true });
  });

  it("yeni koordinatör eski sunucunun durumunu okur", () => {
    const fromOld = {
      t: "durum",
      uyeler: [
        {
          id: "calisan1",
          open: true,
          busy: false,
          lastOutputAt: 5,
          eylem: { tur: "onay", zaman: "z" },
        },
      ],
      mesajlar: [],
    };
    const m = withNewKeys<{ members: Record<string, unknown>[] }>(fromOld, STATUS_WIRE_KEYS);
    expect(m.members[0]).toMatchObject({ open: true, action: { kind: "onay", time: "z" } });
  });

  it("terminal durum çerçevesi yeni ve eski adı birlikte taşır", () => {
    expect(statusFrame(true)).toEqual({ t: "durum", open: true, acik: true });
    expect(statusFrame(false)).toEqual({ t: "durum", open: false, acik: false });
  });
});
