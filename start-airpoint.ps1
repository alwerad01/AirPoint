$bridgePath = Join-Path $PSScriptRoot "powerpoint-bridge.ps1"
$powerShellExe = Join-Path $env:WINDIR "System32\WindowsPowerShell\v1.0\powershell.exe"
if (-not (Test-Path -LiteralPath $powerShellExe)) {
    $powerShellExe = Join-Path $PSHOME "powershell.exe"
}
$bridgeArguments = "-NoProfile -STA -ExecutionPolicy Bypass -File `"$bridgePath`" -ParentProcessId $PID"

try {
    if (-not (Test-Path -LiteralPath $powerShellExe)) { throw "Windows PowerShell is required to run the PowerPoint bridge." }
    $runningPowerShell = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
        $_.Name -in @("powershell.exe", "pwsh.exe") -and
        $_.CommandLine -and
        $_.CommandLine.IndexOf($bridgePath, [StringComparison]::OrdinalIgnoreCase) -ge 0
    }
    foreach ($process in $runningPowerShell) {
        Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
    }

    Start-Process -FilePath $powerShellExe -ArgumentList $bridgeArguments -WindowStyle Hidden | Out-Null
} catch {
    Write-Warning "Could not start the PowerPoint bridge: $($_.Exception.Message)"
}

$pythonLauncher = Get-Command py -ErrorAction SilentlyContinue
if ($pythonLauncher) {
    & py -m http.server 8000 --bind 127.0.0.1
} else {
    & python -m http.server 8000 --bind 127.0.0.1
}
