import { describe, expect, it } from "vitest";
import { rulePath, teamAllowRules } from "./team-permissions.mjs";

describe("ekip terminallerinin hazır izinleri", () => {
  const rules = teamAllowRules("C:\\Mensyn");

  it("kök içinde okuma ve düzenleme, yerel git ve ekip araçları izinli", () => {
    expect(rulePath("C:\\Mensyn\\")).toBe("//c/Mensyn");
    for (const r of [
      "Read(//c/Mensyn/**)",
      "Edit(//c/Mensyn/**)",
      "Bash(git status:*)",
      "Bash(git diff:*)",
      "Bash(git log:*)",
      "Bash(git commit:*)",
      "Bash(work:*)",
      "Bash(task:*)",
      "Bash(throttle run -- npm test:*)",
      "PowerShell(git status:*)",
      "PowerShell(Get-Content:*)",
    ])
      expect(rules).toContain(r);
  });

  it("riskli işler sorulur: push, silme, kurulum, dış ağ ve her komutu açan geniş kurallar yok", () => {
    const text = rules.join("\n");
    expect(text).not.toMatch(
      /git push|git reset|git clean|git checkout|rm\b|Remove-Item|curl|Invoke-WebRequest|npm install|npm i\b|winget|WebFetch|mcp__/,
    );
    // önek kuralı tüm aracı açmasın (throttle run -- <her şey>, git <her şey>)
    for (const broad of [
      "Bash",
      "PowerShell",
      "Bash(throttle:*)",
      "Bash(throttle run:*)",
      "Bash(git:*)",
      "Bash(npm:*)",
      "Bash(npx:*)",
      "Edit",
      "Read",
    ])
      expect(rules).not.toContain(broad);
    expect(rules.every((r) => /^(Read|Edit|Bash|PowerShell)\(.+\)$/.test(r))).toBe(true);
  });
});
