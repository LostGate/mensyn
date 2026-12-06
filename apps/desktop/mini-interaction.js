// Mini görselleştiricinin fare davranışı (mini.html yükler; test için require edilebilir).
// Windows'ta odaklanamayan pencerede (focusable: false) Chromium WM_MOUSEACTIVATE'e MA_NOACTIVATEANDEAT
// döner: gerçek tıklamada basış yutulur, sayfaya pointerdown/click gelmez, yalnız pointerup gelir.
// Bu yüzden tıklama bırakmada (pointerup) değerlendirilir: × konuşma modunu kapatır, kart Workspace'i
// öne getirir. Basış gelen ortamlarda 4 px'ten fazla kıpırdayan basış sürüklemedir.

/** kutu: kart öğesi; mini: ön yükleyici köprüsü (odakla, kapat, surukleBasla, surukle, surukleBitir). */
function setupInteraction(box, mini) {
  let press = null;
  const onButton = (e) => Boolean(e.target && e.target.closest && e.target.closest("button"));

  box.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || onButton(e)) return;
    press = { x: e.clientX, y: e.clientY, moved: false };
    box.setPointerCapture(e.pointerId);
    mini.surukleBasla();
  });
  box.addEventListener("pointermove", (e) => {
    if (!press) return;
    if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 4) return;
    if (!press.moved) box.classList.add("tasiniyor");
    press.moved = true;
    mini.surukle();
  });
  box.addEventListener("pointerup", (e) => {
    if (e.button !== 0) return;
    if (!press) {
      // Basış yutuldu ya da düğmede başladı: bırakma tıklamadır.
      if (onButton(e)) mini.kapat();
      else mini.odakla();
      return;
    }
    const click = !press.moved;
    press = null;
    box.classList.remove("tasiniyor");
    mini.surukleBitir();
    if (click) mini.odakla();
  });
  box.addEventListener("pointercancel", () => {
    if (!press) return;
    press = null;
    box.classList.remove("tasiniyor");
    mini.surukleBitir();
  });
}

if (typeof module !== "undefined") module.exports = { setupInteraction };
