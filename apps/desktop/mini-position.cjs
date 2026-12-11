// Mini görselleştiricinin konumu (saf): varsayılan sağ alt (görev çubuğunun üstü), sürüklenen konum ekranın çalışma alanına sığdırılır.

// Pencerenin 8 px gölge payı var: hap ekran kenarından 8 + 8 = 16 px içeride durur.
const EDGE = 8;

/** Pencereyi alanın içine sığdırır (taşan kenar içeri çekilir). */
function limit(position, size, area) {
  const x = Math.min(Math.max(Math.round(position.x), area.x), area.x + area.width - size.width);
  const y = Math.min(Math.max(Math.round(position.y), area.y), area.y + area.height - size.height);
  return { x, y };
}

/** Çalışma alanının sağ alt köşesi (görev çubuğu çalışma alanının dışında kalır). */
function defaultValue(size, area) {
  return {
    x: area.x + area.width - size.width - EDGE,
    y: area.y + area.height - size.height - EDGE,
  };
}

/**
 * Kayıtlı konum varsa onun düştüğü ekrana (yoksa birincil ekrana) sığdırır; kayıt bozuksa sağ alt.
 * alanlar: ekranların çalışma alanları, ilki birincil.
 */
function startPosition(record, size, areas) {
  const primary = areas[0];
  if (!record || !Number.isFinite(record.x) || !Number.isFinite(record.y)) {
    return defaultValue(size, primary);
  }
  const middleX = record.x + size.width / 2;
  const middleY = record.y + size.height / 2;
  const area =
    areas.find(
      (a) =>
        middleX >= a.x && middleX < a.x + a.width && middleY >= a.y && middleY < a.y + a.height,
    ) ?? primary;
  return limit(record, size, area);
}

module.exports = { limit, defaultValue, startPosition, EDGE };
