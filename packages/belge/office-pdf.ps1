# Office belgesini PDF'e çevirir (PowerPoint / Word / Excel, COM). belge office-pdf tarafından çağrılır.
# Kullanıcının açık Office penceresine dokunmaz: yalnızca kendi açtığı dosyayı kapatır, uygulama
# zaten açık değilse kapatır.
param(
    [Parameter(Mandatory = $true)][string]$Girdi,
    [Parameter(Mandatory = $true)][string]$Cikti
)

$ErrorActionPreference = "Stop"
$Girdi = (Resolve-Path $Girdi).Path
$Cikti = [IO.Path]::GetFullPath($Cikti)
$ext = [IO.Path]::GetExtension($Girdi).ToLower()

if ($ext -in ".pptx", ".ppt") {
    $app = New-Object -ComObject PowerPoint.Application
    $wasOpen = $app.Presentations.Count -gt 0
    # ReadOnly, Untitled, WithWindow (MsoTriState: -1 doğru, 0 yanlış)
    $p = $app.Presentations.Open($Girdi, -1, 0, 0)
    try { $p.SaveAs($Cikti, 32) } finally { $p.Close() }   # 32 = ppSaveAsPDF
    if (-not $wasOpen -and $app.Presentations.Count -eq 0) { $app.Quit() }
}
elseif ($ext -in ".docx", ".doc") {
    $app = New-Object -ComObject Word.Application
    $wasOpen = $app.Documents.Count -gt 0
    $d = $app.Documents.Open($Girdi, $false, $true)          # ConfirmConversions, ReadOnly
    try { $d.ExportAsFixedFormat($Cikti, 17) } finally { $d.Close(0) }   # 17 = wdExportFormatPDF
    if (-not $wasOpen -and $app.Documents.Count -eq 0) { $app.Quit() }
}
elseif ($ext -in ".xlsx", ".xls") {
    $app = New-Object -ComObject Excel.Application
    $wasOpen = $app.Workbooks.Count -gt 0
    $w = $app.Workbooks.Open($Girdi, 0, $true)                # UpdateLinks, ReadOnly
    try { $w.ExportAsFixedFormat(0, $Cikti) } finally { $w.Close($false) }   # 0 = xlTypePDF
    if (-not $wasOpen -and $app.Workbooks.Count -eq 0) { $app.Quit() }
}
else {
    throw "Desteklenmeyen biçim: $ext"
}

# COM başvurularını bırak ki kapatılan Office süreci hemen sonlansın.
[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($app)
[GC]::Collect()
[GC]::WaitForPendingFinalizers()

if (-not (Test-Path $Cikti)) { throw "PDF oluşmadı: $Cikti" }
Write-Output $Cikti
