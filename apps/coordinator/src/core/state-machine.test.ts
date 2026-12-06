import { describe, expect, it } from "vitest";
import { TASK_STATUSES } from "@workspace/shared";
import {
  InvalidTransitionError,
  PAUSABLE,
  TRANSITIONS,
  afterDeliveryDecision,
  afterPlanDecision,
  afterPlanning,
  afterQualityCheck,
  assertTransition,
  canResumeTo,
  canTransition,
  isTerminal,
} from "./state-machine";

describe("geçiş tablosu", () => {
  it("her durum için tanımlıdır ve yalnızca bilinen durumlara gider", () => {
    for (const status of TASK_STATUSES) {
      expect(TRANSITIONS[status]).toBeDefined();
      for (const target of TRANSITIONS[status]) {
        expect(TASK_STATUSES).toContain(target);
      }
    }
  });

  it("kapandi ve iptal uç durumlardır", () => {
    expect(isTerminal("kapandi")).toBe(true);
    expect(isTerminal("iptal")).toBe(true);
    expect(isTerminal("yurutme")).toBe(false);
  });

  it("ana akış sırayla geçer (bölüm 5)", () => {
    const flow = [
      "talep",
      "netlestirme",
      "planlama",
      "plan_onayi",
      "kuyruk",
      "yurutme",
      "kalite_kontrol",
      "teslim",
      "karar",
      "kapandi",
    ] as const;
    for (let i = 0; i < flow.length - 1; i++) {
      expect(canTransition(flow[i]!, flow[i + 1]!)).toBe(true);
    }
  });

  it("geriye ve atlamalı geçişleri reddeder", () => {
    expect(canTransition("talep", "yurutme")).toBe(false);
    expect(canTransition("kapandi", "karar")).toBe(false);
    expect(canTransition("kapandi", "iptal")).toBe(false);
    expect(canTransition("kuyruk", "teslim")).toBe(false);
    expect(() => assertTransition("iptal", "talep")).toThrow(InvalidTransitionError);
  });

  it("kapanmış iş yalnızca yürütmeye (teslim sonrası revize) açılabilir", () => {
    expect(TRANSITIONS.kapandi).toEqual(["yurutme"]);
    expect(TRANSITIONS.iptal).toEqual([]);
  });

  it("uç olmayan her durumdan iptal edilebilir", () => {
    for (const status of TASK_STATUSES) {
      if (isTerminal(status)) continue;
      expect(canTransition(status, "iptal")).toBe(true);
    }
  });

  it("duraklatılabilir durumlar duraklatildi'ye gidip geri dönebilir", () => {
    for (const status of PAUSABLE) {
      expect(canTransition(status, "duraklatildi")).toBe(true);
      expect(canResumeTo("duraklatildi", status)).toBe(true);
    }
    expect(canTransition("teslim", "duraklatildi")).toBe(false);
  });

  it("kota beklemesi yalnızca Claude çağrısı yapan durumlardan girilir ve oraya döner", () => {
    for (const status of ["netlestirme", "planlama", "yurutme", "kalite_kontrol"] as const) {
      expect(canTransition(status, "kota_bekliyor")).toBe(true);
      expect(canResumeTo("kota_bekliyor", status)).toBe(true);
    }
    expect(canTransition("kuyruk", "kota_bekliyor")).toBe(false);
  });
});

describe("karar yardımcıları", () => {
  it("küçük ve orta görev onaysız kuyruğa girer, büyük plan onayına gider", () => {
    expect(afterPlanning("kucuk")).toBe("kuyruk");
    expect(afterPlanning("orta")).toBe("kuyruk");
    expect(afterPlanning("buyuk")).toBe("plan_onayi");
  });

  it("plan kararı", () => {
    expect(afterPlanDecision("onaylandi")).toBe("kuyruk");
    expect(afterPlanDecision("revize")).toBe("planlama");
    expect(afterPlanDecision("reddedildi")).toBe("iptal");
  });

  it("KG en fazla 2 denemede geçmezse engellenir", () => {
    expect(afterQualityCheck(true, 1, 2)).toBe("teslim");
    expect(afterQualityCheck(false, 1, 2)).toBe("yurutme");
    expect(afterQualityCheck(false, 2, 2)).toBe("engellendi");
    expect(afterQualityCheck(false, 3, 2)).toBe("engellendi");
  });

  it("teslim kararı", () => {
    expect(afterDeliveryDecision("onaylandi")).toBe("kapandi");
    expect(afterDeliveryDecision("revize")).toBe("yurutme");
    expect(afterDeliveryDecision("reddedildi")).toBe("kapandi");
  });

  it("karar yardımcılarının sonuçları geçiş tablosuyla tutarlıdır", () => {
    expect(canTransition("planlama", afterPlanning("kucuk"))).toBe(true);
    expect(canTransition("planlama", afterPlanning("buyuk"))).toBe(true);
    for (const d of ["onaylandi", "revize", "reddedildi"] as const) {
      expect(canTransition("plan_onayi", afterPlanDecision(d))).toBe(true);
      expect(canTransition("karar", afterDeliveryDecision(d))).toBe(true);
    }
    expect(canTransition("kalite_kontrol", afterQualityCheck(false, 2, 2))).toBe(true);
  });

  it("birleştirme hatası kararı engeller, sorun giderilince karara dönülür", () => {
    expect(canTransition("karar", "engellendi")).toBe(true);
    expect(canTransition("engellendi", "karar")).toBe(true);
  });
});
