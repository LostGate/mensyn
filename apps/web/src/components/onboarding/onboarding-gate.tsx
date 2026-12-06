"use client";
// Karşılama akışını yalnız ilk açılışta gösterir (setup.onboardingDone false) ya da Ayarlar'dan
// yeniden başlatılınca (`?onboarding=1`). Akış kodu ilk gerektiğinde yüklenir.
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { refreshSetup } from "@/lib/setup";
import {
  RESTART_PARAM,
  loadProfile,
  loadSetup,
  type ProfileData,
  type SetupData,
} from "@/lib/onboarding/setup-api";

const Onboarding = dynamic(() => import("./onboarding").then((m) => m.Onboarding), {
  ssr: false,
});

interface Ready {
  setup: SetupData;
  profile: ProfileData;
}

function clearRestartParam() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(RESTART_PARAM)) return;
  url.searchParams.delete(RESTART_PARAM);
  window.history.replaceState(window.history.state, "", url.toString());
}

export function OnboardingGate({ port }: { port: number }) {
  const [ready, setReady] = useState<Ready | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const setup = await loadSetup();
      if (!setup || !alive) return;
      const forced = new URLSearchParams(window.location.search).get(RESTART_PARAM) === "1";
      if (setup.onboardingDone && !forced) return;
      const profile = await loadProfile();
      if (alive) setReady({ setup, profile });
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (!ready) return null;
  // Kabuğun dönüşümlü kaplarından bağımsız, tam ekran katman.
  return createPortal(
    <Onboarding
      setup={ready.setup}
      profile={ready.profile}
      port={port}
      onClose={({ reload, to }) => {
        clearRestartParam();
        // Taslak (?yaz=) sohbet kutusuna yalnız ilk çizimde girer: tam sayfa geçişi gerekir.
        if (to) {
          window.location.assign(new URL(to, window.location.href).href);
          return;
        }
        if (reload) {
          window.location.reload();
          return;
        }
        void refreshSetup();
        setReady(null);
      }}
    />,
    document.body,
  );
}
