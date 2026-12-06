"use client";

// STL/GLB önizleme: three.js (STLLoader, GLTFLoader, OrbitControls). Sürükle: döndür, tekerlek:
// yakınlaştır, sağ tık: kaydır, çift tık: başa dön. Model ortalanır ve kameraya sığdırılır.
// Renkler uygulama paletinden (--muted zemin, --accent-blue STL malzemesi).
import { useEffect, useRef, useState } from "react";
import type * as THREE from "three";
import { deliveryText as t } from "@/lib/strings";
import { Skeleton } from "./previewers";

function cssColor(name: string, backup: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || backup;
}

export function Model3B({ url, ad: name }: { url: string; ad: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"yukleniyor" | "hazir" | "hata">("yukleniyor");

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let cancel = false;
    let clear = () => {};

    void (async () => {
      const [three, { OrbitControls }, { STLLoader }, { GLTFLoader }] = await Promise.all([
        import("three"),
        import("three/examples/jsm/controls/OrbitControls.js"),
        import("three/examples/jsm/loaders/STLLoader.js"),
        import("three/examples/jsm/loaders/GLTFLoader.js"),
      ]);
      if (cancel) return;
      const renderer = new three.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = three.SRGBColorSpace;
      el.appendChild(renderer.domElement);
      renderer.domElement.style.display = "block";

      const scene = new three.Scene();
      const camera = new three.PerspectiveCamera(40, 1, 0.01, 1000);
      scene.add(new three.HemisphereLight(0xffffff, 0x444444, 1.6));
      const light = new three.DirectionalLight(0xffffff, 2.2);
      light.position.set(3, 5, 4);
      scene.add(light);
      const backLight = new three.DirectionalLight(0xffffff, 0.6);
      backLight.position.set(-4, 2, -3);
      scene.add(backLight);

      const check = new OrbitControls(camera, renderer.domElement);
      check.enableDamping = true;

      let object: THREE.Object3D;
      try {
        if (/\.stl$/i.test(name)) {
          const geo = await new STLLoader().loadAsync(url);
          geo.computeVertexNormals();
          const color = new three.Color(cssColor("--accent-blue", "#3b82c4"));
          object = new three.Mesh(
            geo,
            new three.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1 }),
          );
          // STL çoğunlukla Z yukarı (CAD); three Y yukarı.
          object.rotation.x = -Math.PI / 2;
        } else {
          object = (await new GLTFLoader().loadAsync(url)).scene;
        }
      } catch {
        if (!cancel) setState("hata");
        renderer.dispose();
        renderer.domElement.remove();
        return;
      }
      if (cancel) {
        renderer.dispose();
        return;
      }
      scene.add(object);
      object.updateMatrixWorld(true);

      // Ortala ve sığdır.
      const boxLimit = new three.Box3().setFromObject(object);
      const center = boxLimit.getCenter(new three.Vector3());
      const size = boxLimit.getSize(new three.Vector3()).length() || 1;
      object.position.sub(center);
      const startTime = new three.Vector3(size * 1.15, size * 0.8, size * 1.15);
      const backToStart = () => {
        camera.position.copy(startTime);
        camera.near = size / 100;
        camera.far = size * 100;
        camera.updateProjectionMatrix();
        check.target.set(0, 0, 0);
        check.update();
      };
      backToStart();
      renderer.domElement.addEventListener("dblclick", backToStart);

      const resize = () => {
        const w = el.clientWidth || 1;
        const h = el.clientHeight || 1;
        renderer.setSize(w, h, false);
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      // İsteğe bağlı çizim: model yalnız kamera oynayınca (sürükleme, yakınlaştırma, sönümlenme) ya da
      // boyut değişince yeniden çizilir; duran önizleme her karede GPU harcamaz.
      let frame = 0;
      const draw = () => {
        frame = 0;
        const played = check.update();
        renderer.render(scene, camera);
        if (played) request();
      };
      const request = () => {
        if (!frame) frame = requestAnimationFrame(draw);
      };
      check.addEventListener("change", request);
      resize();
      const ro = new ResizeObserver(() => {
        resize();
        request();
      });
      ro.observe(el);
      draw();
      setState("hazir");

      clear = () => {
        cancelAnimationFrame(frame);
        check.removeEventListener("change", request);
        ro.disconnect();
        check.dispose();
        renderer.domElement.removeEventListener("dblclick", backToStart);
        scene.traverse((o) => {
          const m = o as THREE.Mesh;
          m.geometry?.dispose();
          const mat = m.material as THREE.Material | THREE.Material[] | undefined;
          if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
          else mat?.dispose();
        });
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => {
      cancel = true;
      clear();
    };
  }, [url, name]);

  return (
    <div className="relative size-full">
      <div ref={box} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      {state === "yukleniyor" && (
        <div className="absolute inset-0">
          <Skeleton satir={10} />
        </div>
      )}
      {state === "hata" && (
        <p className="text-muted-foreground absolute inset-0 flex items-center justify-center text-sm">
          {t.modelOpenFailed}
        </p>
      )}
      {state === "hazir" && (
        <span className="bg-card/90 text-muted-foreground pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full border px-3 py-1 text-xs whitespace-nowrap">
          {t.modelHint}
        </span>
      )}
    </div>
  );
}
