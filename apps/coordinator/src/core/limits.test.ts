import { describe, expect, it } from "vitest";
import { evaluateToolUse, isInside, type LimitContext } from "./limits";

const wt = "C:\\Workspace\\veri\\worktrees\\abc";
const se: LimitContext = { role: "software_engineer", worktreePath: wt };
const qa: LimitContext = { role: "qa_engineer", worktreePath: wt };
const ra: LimitContext = { role: "research_analyst", worktreePath: wt };

const bash = (command: string, ctx: LimitContext) =>
  evaluateToolUse("Bash", { command }, ctx).decision;

describe("isInside", () => {
  it("alt yolları tanır, dışarıyı ve .. kaçışını reddeder", () => {
    expect(isInside(wt, `${wt}\\src\\a.ts`)).toBe(true);
    expect(isInside(wt, wt)).toBe(true);
    expect(isInside(wt, "C:\\Workspace\\projeler\\robot-projesi\\README.md")).toBe(false);
    expect(isInside(wt, `${wt}\\..\\def\\x`)).toBe(false);
  });
});

describe("dosya araçları", () => {
  it("worktree içine yazmaya izin verir, dışına vermez", () => {
    expect(evaluateToolUse("Write", { file_path: `${wt}\\README.md` }, se).decision).toBe("allow");
    expect(evaluateToolUse("Edit", { file_path: "src/index.ts" }, se).decision).toBe("allow");
    expect(evaluateToolUse("Write", { file_path: "C:\\Windows\\x.txt" }, se).decision).toBe("deny");
    expect(
      evaluateToolUse("Write", { file_path: "..\\..\\..\\projeler\\robot-projesi\\a.md" }, se)
        .decision,
    ).toBe("deny");
  });
  it(".hafiza salt okunurdur", () => {
    expect(evaluateToolUse("Edit", { file_path: ".memory/status.md" }, se).decision).toBe("deny");
    expect(evaluateToolUse("Read", { file_path: ".memory/status.md" }, se).decision).toBe("allow");
  });
  it("KG yazamaz", () => {
    expect(evaluateToolUse("Write", { file_path: "a.md" }, qa).decision).toBe("deny");
  });
  it("worktree dışı okuma reddedilir", () => {
    expect(
      evaluateToolUse("Read", { file_path: "C:\\Users\\user\\.ssh\\id_rsa" }, se).decision,
    ).toBe("deny");
    expect(evaluateToolUse("Grep", { pattern: "x" }, se).decision).toBe("allow");
  });
});

describe("Bash sınırları", () => {
  it("dış etkili komutlar onaya düşer", () => {
    expect(bash("git push origin ws/x", se)).toBe("ask");
    expect(bash("npm publish", se)).toBe("ask");
    expect(bash("npx wrangler@4 deploy", se)).toBe("ask");
    expect(bash("git reset --hard HEAD~1", se)).toBe("ask");
    expect(bash("curl -X POST https://x.y -d a=b", se)).toBe("ask");
    expect(bash("pip install requests", se)).toBe("ask");
  });
  it("silme: worktree içinde serbest, dışında veya korumalı yolda onaya düşer", () => {
    expect(bash("rm -rf build", se)).toBe("allow");
    expect(bash("rm old_readme.tmp", se)).toBe("allow");
    expect(bash("Remove-Item -Recurse dist", se)).toBe("allow");
    expect(bash("rm -rf docs/tmp-notlar && git status", se)).toBe("allow");
    expect(bash("rm -rf C:\\Windows\\Temp\\x", se)).toBe("ask");
    expect(bash("rm -rf ../other", se)).toBe("ask");
    expect(bash("rm -rf .", se)).toBe("ask");
    expect(bash("rm -rf .git", se)).toBe("ask");
    expect(bash("rm .memory/status.md", se)).toBe("ask");
    expect(bash("rm -rf", se)).toBe("ask");
    expect(bash("rm -rf *", se)).toBe("ask"); // kök joker
  });
  it("force push, ana dala geçiş ve dal oluşturma her zaman reddedilir", () => {
    expect(bash("git push --force", se)).toBe("deny");
    expect(bash("git checkout main", se)).toBe("deny");
    expect(bash("git switch master", se)).toBe("deny");
    expect(bash("git checkout -b docs/readme-en", se)).toBe("deny");
    expect(bash("git switch -c feature", se)).toBe("deny");
    expect(bash("git branch docs/readme-en", se)).toBe("deny");
    expect(bash("git branch --show-current", se)).toBe("allow");
    expect(bash("git branch", se)).toBe("allow");
  });
  it("olağan geliştirme komutlarına izin verir", () => {
    expect(bash("npm test", se)).toBe("allow");
    expect(bash("git add -A && git commit -m 'Add readme'", se)).toBe("allow");
    expect(bash("python -m pytest -q", se)).toBe("allow");
    expect(bash("echo formatted | tee out.txt", se)).toBe("allow");
    expect(bash("git rm old.tmp && git commit -m 'Remove temp'", se)).toBe("allow");
  });
  it("cd ile worktree dışına çıkılamaz", () => {
    expect(bash("cd C:\\Workspace\\projeler\\robot-projesi && ls", se)).toBe("deny");
    expect(bash("cd uygulama && npm test", se)).toBe("allow");
  });
  it("KG doğrulama ve salt okunur komutları çalıştırır", () => {
    expect(bash("git diff --stat main...HEAD", qa)).toBe("allow");
    expect(bash("npm run typecheck && npm test", qa)).toBe("allow");
    expect(bash("python -m pytest", qa)).toBe("allow");
    expect(bash("git ls-files docs | awk -F/ '{print $1}' | sort -u | head -40", qa)).toBe("allow");
    expect(bash('git ls-files a b && git check-ignore -v x.tmp; echo "exit=$?"', qa)).toBe("allow");
    expect(
      bash(
        'echo "== main ==" && git show main:README.md | diff - old.tmp && for p in a b; do [ -e "$p" ] && echo "ok $p"; done',
        qa,
      ),
    ).toBe("allow");
    expect(bash("git branch --list 'docs/*'", qa)).toBe("allow");
  });
  it("KG yazamaz ve değiştiremez", () => {
    expect(bash("npm run dev", qa)).toBe("deny");
    expect(bash("git commit -m x", qa)).toBe("deny");
    expect(bash("echo x > a.txt", qa)).toBe("deny");
    expect(bash("cat a >> b", qa)).toBe("deny");
    expect(bash("sed -i 's/a/b/' f.txt", qa)).toBe("deny");
    expect(bash("rm -rf dist", qa)).toBe("deny");
    expect(bash("git show HEAD 2>/dev/null | head", qa)).toBe("allow"); // zararsız yönlendirme
    expect(bash("npm test 2>&1 | tail -20", qa)).toBe("allow");
  });
});

describe("web ve diğer araçlar", () => {
  it("web araçları araştırma ve yazılım rollerine açık, KG'ye kapalı", () => {
    expect(evaluateToolUse("WebSearch", { query: "x" }, ra).decision).toBe("allow");
    expect(evaluateToolUse("WebFetch", { url: "https://x" }, se).decision).toBe("allow");
    expect(evaluateToolUse("WebSearch", { query: "x" }, qa).decision).toBe("deny");
  });
  it("workspace MCP araçları serbest, alt ajan başlatma kapalı", () => {
    expect(evaluateToolUse("mcp__workspace__adim_bildir", { step: "x" }, qa).decision).toBe(
      "allow",
    );
    expect(evaluateToolUse("Agent", {}, se).decision).toBe("deny");
  });
});

describe("proje ana klasörü (salt okunur kök)", () => {
  const root = "C:/Workspace/projeler/robot-projesi";
  const ctx: LimitContext = { role: "software_engineer", worktreePath: wt, readOnlyRoots: [root] };
  it("Read/Glob ana klasörden okuyabilir, yazamaz", () => {
    expect(
      evaluateToolUse("Read", { file_path: `${root}/donanim/mekanik/stl/Axis_1.STL` }, ctx)
        .decision,
    ).toBe("allow");
    expect(
      evaluateToolUse("Glob", { pattern: "**/*.STL", path: `${root}/donanim/mekanik` }, ctx)
        .decision,
    ).toBe("allow");
    expect(evaluateToolUse("Write", { file_path: `${root}/README.md` }, ctx).decision).toBe("deny");
    expect(
      evaluateToolUse("Read", { file_path: "C:/Workspace/projeler/baska/a.md" }, ctx).decision,
    ).toBe("deny");
  });
  it("Bash ana klasörde yalnızca okuma komutları çalıştırır", () => {
    expect(bash(`ls "${root}/donanim/mekanik/stl"`, ctx)).toBe("allow");
    expect(bash(`find ${root}/donanim/mekanik -name "*.SLDPRT" | head -20`, ctx)).toBe("allow");
    expect(bash(`git -C "${root}" log --oneline -5`, ctx)).toBe("allow");
    expect(bash(`cd "${root}" && git commit -am x`, ctx)).toBe("deny");
    expect(bash(`git -C "${root}" commit -m x`, ctx)).toBe("deny");
    expect(bash(`cp a.txt "${root}/a.txt"`, ctx)).toBe("deny");
    expect(bash(`ls "${root}" > list.txt`, ctx)).toBe("deny");
  });
});

describe("kabuk sözdizimi atlatmaları", () => {
  it("anahtar kelimeyle başlayan parçalar içindeki komut denetlenir (KG)", () => {
    expect(bash("for f in a b; do rm -rf $f; done", qa)).toBe("deny");
    expect(bash("if true; then git commit -m x; fi", qa)).toBe("deny");
    expect(bash("while read l; do npm run dev; done < list", qa)).toBe("deny");
    expect(bash("FOO=1 npm run dev", qa)).toBe("deny");
    expect(bash("{ git commit -m x; }", qa)).toBe("deny");
  });
  it("komut ikamesi içindeki komut denetlenir", () => {
    expect(bash("echo $(git commit -m x)", qa)).toBe("deny");
    expect(bash("echo `npm run dev`", qa)).toBe("deny");
    expect(bash('[ -n "$(git ls-files a | head -1)" ] && echo ok', qa)).toBe("allow");
  });
  it("KG yazan/silen find ve sed kullanamaz", () => {
    expect(bash("find . -name '*.tmp' -delete", qa)).toBe("deny");
    expect(bash("find . -exec cat {} +", qa)).toBe("deny");
    expect(bash("sed -n '1,20p' a.md", qa)).toBe("allow");
    expect(bash("git branch -D ws/x", qa)).not.toBe("allow");
    expect(bash("git remote add x y", qa)).toBe("deny");
  });
  it("gerçek KG komutlarına izin verilir", () => {
    expect(
      bash(
        'for p in a b .gitignore; do if git ls-files --error-unmatch "$p" >/dev/null 2>&1 || [ -n "$(git ls-files "$p" | head -1)" ]; then echo "OK $p"; else echo "MISSING $p"; fi; done; grep -n "47815" uygulama/README.md 2>/dev/null | head -20; ls docs/rapor',
        qa,
      ),
    ).toBe("allow");
    expect(
      bash(
        "git diff --stat e7f8e16~1..HEAD; echo \"rc=$?\"; git remote -v; git branch -r 2>&1 | head; git ls-remote --heads origin 2>&1 | head -5; for c in a b; do git show --stat --format='%h %s' $c; done",
        qa,
      ),
    ).toBe("allow");
  });
  it("yazılım rolünde gizlenmiş silmeler yakalanır", () => {
    expect(bash("for d in x; do rm -rf C:/Windows/Temp/$d; done", se)).toBe("ask");
    expect(bash("echo $(rm -rf ../other)", se)).toBe("ask");
    expect(bash("git ls-files | xargs rm", se)).toBe("ask");
    expect(bash("find . -name '*.tmp' -delete", se)).toBe("ask");
    expect(bash("for f in *.tmp; do rm $f; done", se)).toBe("allow"); // worktree içi
  });
  it("proje ana klasöründe döngüyle kopyalama/yazma reddedilir", () => {
    const root = "C:/Workspace/projeler/robot-projesi";
    const ctx: LimitContext = {
      role: "software_engineer",
      worktreePath: wt,
      readOnlyRoots: [root],
    };
    expect(bash("for f in " + root + "/donanim/*; do cp $f .; done", ctx)).toBe("deny");
    expect(bash("for f in " + root + "/donanim/*; do ls $f; done", ctx)).toBe("allow");
  });
});

describe("tırnak ve atama duyarlılığı", () => {
  it("tırnak içindeki ; ve | bölmez", () => {
    expect(bash("sed -n '53p;515,522p;535,560p' a.ino; echo ----", qa)).toBe("allow");
    expect(bash("grep -E 'a|b' x.md | head", qa)).toBe("allow");
    expect(bash('echo "a; git commit -m x"', qa)).toBe("allow");
  });
  it("yalnızca değişken atayan parçalar komut sayılmaz", () => {
    expect(bash("F=uygulama/a.ino; sed -n '1,5p' $F", qa)).toBe("allow");
    expect(bash("X=$(git log -1 --format=%h); echo $X", qa)).toBe("allow");
    expect(bash("X=$(npm run dev)", qa)).toBe("deny");
  });
  it("tırnak içindeki > yönlendirme sayılmaz, gerçek yönlendirme sayılır", () => {
    expect(bash("awk '$1 > 5' a.txt", qa)).toBe("allow");
    expect(bash('echo "a > b"', qa)).toBe("allow");
    expect(bash("awk '{print}' a.txt > b.txt", qa)).toBe("deny");
  });
  it("tek tırnak içindeki $( ikame sayılmaz", () => {
    expect(bash("awk '{print $(NF)}' a.txt", qa)).toBe("allow");
  });
});

describe("yalıtım: canlı veritabanı ve başka görevler", () => {
  const root = "C:/Workspace/veri/worktrees";
  const own = `${root}/abc`;
  const ctx: LimitContext = {
    role: "software_engineer",
    worktreePath: own,
    worktreeRoot: root,
    forbiddenPaths: ["C:/Workspace/veri/workspace.db"],
    readOnlyRoots: ["C:/Workspace/sistem"],
  };
  it("canlı veritabanına hiçbir araçla erişilmez", () => {
    expect(
      evaluateToolUse("Read", { file_path: "C:/Workspace/veri/workspace.db" }, ctx).decision,
    ).toBe("deny");
    expect(
      bash(
        "sqlite3 C:/Workspace/veri/workspace.db \"update approvals set status='onaylandi'\"",
        ctx,
      ),
    ).toBe("deny");
    expect(bash("node -e \"require('better-sqlite3')('workspace.db')\"", ctx)).toBe("deny");
    expect(bash("ls ../../", ctx)).toBe("deny");
    expect(bash("cat ../../../veri/logs/x", ctx)).toBe("deny");
  });
  it("başka görevlerin worktree'lerine erişilmez, kendi worktree'sine erişilir", () => {
    expect(evaluateToolUse("Read", { file_path: `${root}/baska/README.md` }, ctx).decision).toBe(
      "deny",
    );
    expect(bash(`cat ${root}/baska/README.md`, ctx)).toBe("deny");
    expect(bash(`cat ${own}/README.md && ls ${own}/docs`, ctx)).toBe("allow");
    expect(evaluateToolUse("Read", { file_path: `${own}/README.md` }, ctx).decision).toBe("allow");
    expect(bash("cat ../README.md", ctx)).toBe("allow"); // tek seviye (alt klasörden köke) serbest
    expect(bash("git diff main..HEAD", ctx)).toBe("allow"); // git aralığı yol değil
  });
});

describe("Mekanik Tasarım ve cad aracı", () => {
  const wt = "C:/Workspace/veri/worktrees/t1";
  const repo = "C:/Workspace/projeler/kol";
  const ctx = (role: "mechanical_engineer" | "qa_engineer") => ({
    role,
    worktreePath: wt,
    readOnlyRoots: [repo],
  });

  it("modelleme rolü web'e erişir ve cad çalıştırır", () => {
    expect(
      evaluateToolUse("WebSearch", { query: "M3 vida" }, ctx("mechanical_engineer")).decision,
    ).toBe("allow");
    expect(
      evaluateToolUse(
        "Bash",
        { command: "cad calistir .ciktilar-calisma/p.py" },
        ctx("mechanical_engineer"),
      ).decision,
    ).toBe("allow");
  });

  it("ana klasördeki CAD dosyası cad bilgi/onizleme ile okunur, başka komutla işlenmez", () => {
    const stl = "C:/Workspace/projeler/kol/cad/govde.stl";
    expect(
      evaluateToolUse("Bash", { command: `cad bilgi ${stl}` }, ctx("mechanical_engineer")).decision,
    ).toBe("allow");
    expect(
      evaluateToolUse(
        "Bash",
        { command: `cad calistir x.py -- ${stl}` },
        ctx("mechanical_engineer"),
      ).decision,
    ).toBe("deny");
  });

  it("SolidWorks: modelleme rolü ana klasördeki dosyayla cad sw kullanır; KG yalnızca bilgi/girişim", () => {
    const part = "C:/Workspace/projeler/kol/cad/braket.SLDPRT";
    expect(
      evaluateToolUse("Bash", { command: `cad sw bilgi "${part}"` }, ctx("mechanical_engineer"))
        .decision,
    ).toBe("allow");
    expect(
      evaluateToolUse(
        "Bash",
        { command: `cad sw degistir "${part}" .ciktilar/braket-v2.SLDPRT --boyut "D1@X=5"` },
        ctx("mechanical_engineer"),
      ).decision,
    ).toBe("allow");
    expect(
      evaluateToolUse("Bash", { command: "cad sw girisim .ciktilar/m.SLDASM" }, ctx("qa_engineer"))
        .decision,
    ).toBe("allow");
    expect(
      evaluateToolUse("Bash", { command: "cad sw degistir a.SLDPRT b.SLDPRT" }, ctx("qa_engineer"))
        .decision,
    ).toBe("deny");
  });

  it("KiCad: Elektronik rol eda komutlarını ana klasördeki dosyayla kullanır; KG denetler ama üretmez", () => {
    const sch = "C:/Workspace/projeler/kol/pcb/kart.kicad_sch";
    const ee = { role: "electronics_engineer" as const, worktreePath: wt, readOnlyRoots: [repo] };
    expect(evaluateToolUse("Bash", { command: `eda erc "${sch}"` }, ee).decision).toBe("allow");
    expect(evaluateToolUse("WebFetch", { url: "https://jlcpcb.com/parts" }, ee).decision).toBe(
      "allow",
    );
    expect(
      evaluateToolUse("Bash", { command: "eda drc pcb/kart.kicad_pcb" }, ctx("qa_engineer"))
        .decision,
    ).toBe("allow");
    expect(
      evaluateToolUse("Bash", { command: "eda uretim pcb/kart.kicad_pcb x" }, ctx("qa_engineer"))
        .decision,
    ).toBe("deny");
  });

  it("KG modeli cad ile inceleyebilir", () => {
    expect(
      evaluateToolUse("Bash", { command: "cad bilgi .ciktilar/parca.stl" }, ctx("qa_engineer"))
        .decision,
    ).toBe("allow");
  });
});
