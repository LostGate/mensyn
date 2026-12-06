export type CaseSuffix = "in" | "e" | "i" | "de" | "den";
/** Ada hâl ekini kesme işaretiyle ekler: `halEki("Deniz", "in")` → "Deniz'in". */
export function caseSuffix(name: string, suffix: CaseSuffix): string;
