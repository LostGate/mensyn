# Eski ad (2026-12-04): betik artık refresh-icon-cache.ps1. Görev Zamanlayıcı, kısayollar ve eski çağrılar bu yolu
# kullanabilir; parametreler eski adlarıyla da geçer ([Alias]). Çıkış kodu aynen döner.
& (Join-Path $PSScriptRoot "refresh-icon-cache.ps1") @args
if (-not $?) { exit $(if ($LASTEXITCODE) { $LASTEXITCODE } else { 1 }) }
exit 0
