// Seçili öğeyi görünür alana kaydırma kararı. Yalnız seçim değişince kaydırılır; veri yenilemesi
// (5 sn'lik yoklama) aynı seçimle tekrar çağırsa da kullanıcının kaydırma konumu korunur.
export function scrollWatcher() {
  let last: string | null = null;
  return (selected: string | null): boolean => {
    if (selected === last) return false;
    last = selected;
    return selected !== null;
  };
}
