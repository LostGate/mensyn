# Workspace'te iş varken Windows'un uykuya geçmesini engeller (PLAN 9.8). Ekran kapanabilir.
# Koordinatör başlatır ve iş bitince sonlandırır. Kalıcı ayar değiştirmez: süreç bitince durum kendiliğinden kalkar.
# Koordinatör süreci ölürse bu betik de kapanır (yetim kalmaz).
param([Parameter(Mandatory = $true)][int]$ParentPid)

Add-Type -Namespace WorkspacePower -Name Native -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("kernel32.dll")]
public static extern uint SetThreadExecutionState(uint esFlags);
'@

$ES_CONTINUOUS = [uint32]2147483648       # 0x80000000
$ES_SYSTEM_REQUIRED = [uint32]1           # 0x00000001

[void][WorkspacePower.Native]::SetThreadExecutionState($ES_CONTINUOUS -bor $ES_SYSTEM_REQUIRED)
try {
    while (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue) {
        Start-Sleep -Seconds 20
    }
}
finally {
    [void][WorkspacePower.Native]::SetThreadExecutionState($ES_CONTINUOUS)
}
