# Web arayüzü derleme klasörleri: .next ve .next-b. Etkin olan apps\web\.next-aktif dosyasında yazar;
# web sunucusu (apps/web/scripts/calistir.mjs) onunla açılır. Canlı güncelleme yeni sürümü eski sürüm
# çalışırken diğer klasöre derler; derleme hata verirse eski sürüm hiç durmadan çalışmaya devam eder.
# start.ps1 ve live-update.ps1 tarafından dot-source edilir.

function Get-WebActive([string]$root) {
    $mark = Join-Path $root "apps\web\.next-aktif"
    if (Test-Path $mark) {
        $name = (Get-Content $mark -Raw).Trim()
        if (($name -eq ".next" -or $name -eq ".next-b") -and (Test-Path (Join-Path $root "apps\web\$name\BUILD_ID"))) {
            return $name
        }
    }
    return ".next"
}

function Get-WebOther([string]$name) {
    if ($name -eq ".next") { return ".next-b" } else { return ".next" }
}

function Set-WebActive([string]$root, [string]$name) {
    Set-Content -Path (Join-Path $root "apps\web\.next-aktif") -Value $name -Encoding ascii -NoNewline
}

# Derleme damgası: klasördeki derlemenin ait olduğu commit (yoksa boş).
function Get-WebStamp([string]$root, [string]$name) {
    $stamp = Join-Path $root "apps\web\$name\workspace-build.txt"
    if (Test-Path $stamp) { return (Get-Content $stamp -Raw).Trim() }
    return ""
}

# Verilen klasöre derler ve HEAD'i damgalar; hata verirse fırlatır (etkin klasöre dokunmaz).
function Invoke-WebBuild([string]$root, [string]$name, [string]$buildLog) {
    $previous = $env:NEXT_DIST_DIR
    $env:NEXT_DIST_DIR = $name
    try {
        cmd.exe /c "npm run build:web > `"$buildLog`" 2>&1"
        if ($LASTEXITCODE -ne 0) { throw "Web derlemesi başarısız; ayrıntı: $buildLog" }
    }
    finally { $env:NEXT_DIST_DIR = $previous }
    $head = (git -C $root rev-parse HEAD).Trim()
    Set-Content -Path (Join-Path $root "apps\web\$name\workspace-build.txt") -Value $head -Encoding ascii
}
