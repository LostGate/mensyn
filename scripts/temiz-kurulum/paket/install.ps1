# Paketin kurulum girişi (KUR.cmd çift tıklanınca çalışır). Asıl kurulum sistem kodunun içindeki
# scripts\setup.ps1'dedir (depodan "npm run setup" ile de aynı betik çalışır). Bu dosya yalnız paketin
# yerlerini verir: kaynak <paket>\sistem, şablonlar <paket>\sablonlar, sürüm türü TUR.txt.
# Parametreler aynen geçer, ör.: install.ps1 -Kok D:\Workspace -Ad Ada -Sessiz
$pkg = $PSScriptRoot
$kindFile = Join-Path $pkg "TUR.txt"
$kind = if (Test-Path $kindFile) { (Get-Content $kindFile -Raw).Trim() } else { "tam" }
& (Join-Path $pkg "sistem\scripts\setup.ps1") -Source (Join-Path $pkg "sistem") -Templates (Join-Path $pkg "sablonlar") -Kind $kind @args
exit $LASTEXITCODE
