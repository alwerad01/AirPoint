param([int]$ParentProcessId = 0)

Add-Type -AssemblyName System.Windows.Forms

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class AirPointMouse {
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool SetCursorPos(int x, int y);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extraInfo);

    public static void Click() {
        mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
        mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
    }
}
"@

$script:application = $null
$script:presentation = $null
$script:slideShowWindow = $null
$script:allowedOrigins = @(
    "http://localhost:8000",
    "http://127.0.0.1:8000",
    "http://localhost:8080",
    "http://127.0.0.1:8080"
)
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 8765)

function Send-JsonResponse {
    param(
        [System.Net.Sockets.NetworkStream] $Stream,
        [int] $StatusCode,
        [string] $StatusText,
        [hashtable] $Payload,
        [string] $Origin
    )

    $json = $Payload | ConvertTo-Json -Depth 5 -Compress
    $body = [System.Text.Encoding]::UTF8.GetBytes($json)
    $headers = @(
        "HTTP/1.1 $StatusCode $StatusText",
        "Content-Type: application/json; charset=utf-8",
        "Content-Length: $($body.Length)",
        "Cache-Control: no-store",
        "Connection: close"
    )
    if ($script:allowedOrigins -contains $Origin) {
        $headers += "Access-Control-Allow-Origin: $Origin"
        $headers += "Access-Control-Allow-Methods: GET, OPTIONS"
        $headers += "Access-Control-Allow-Private-Network: true"
        $headers += "Vary: Origin"
    }
    $headerBytes = [System.Text.Encoding]::ASCII.GetBytes(($headers -join "`r`n") + "`r`n`r`n")
    $Stream.Write($headerBytes, 0, $headerBytes.Length)
    if ($body.Length -gt 0) { $Stream.Write($body, 0, $body.Length) }
    $Stream.Flush()
}

function Get-ActivePowerPointApplication {
    if ($script:application) {
        try {
            $null = $script:application.Presentations.Count
            return $script:application
        } catch {
            $script:application = $null
        }
    }

    try {
        $script:application = [System.Runtime.InteropServices.Marshal]::GetActiveObject("PowerPoint.Application")
        return $script:application
    } catch {
        return $null
    }
}

function Attach-RunningSlideShow {
    $application = Get-ActivePowerPointApplication
    if (-not $application) { return $false }

    try {
        if ([int]$application.SlideShowWindows.Count -lt 1) { return $false }
        $script:slideShowWindow = $application.SlideShowWindows.Item(1)
        $script:presentation = $script:slideShowWindow.Presentation
        return $true
    } catch {
        $script:slideShowWindow = $null
        $script:presentation = $null
        return $false
    }
}

function Get-ActiveSlideShowView {
    $application = Get-ActivePowerPointApplication
    if (-not $application) { return $null }
    if (-not $script:slideShowWindow) { [void](Attach-RunningSlideShow) }
    if (-not $script:slideShowWindow) { return $null }

    try {
        $view = $script:slideShowWindow.View
        if (-not $view -or [int]$view.State -eq 5) {
            $script:slideShowWindow = $null
            $script:presentation = $null
            return $null
        }
        return $view
    } catch {
        $script:slideShowWindow = $null
        $script:presentation = $null
        $script:application = $null
        return $null
    }
}

function Get-BridgeStatus {
    $view = Get-ActiveSlideShowView
    if (-not $view) {
        $application = Get-ActivePowerPointApplication
        $activePresentation = $null
        if ($application) {
            try { $activePresentation = $application.ActivePresentation } catch {}
        }
        if ($activePresentation) {
            return @{
                available = $true
                connected = $false
                hasPresentation = $true
                fileName = [string]$activePresentation.Name
                message = "A presentation is open in PowerPoint. Start its slideshow to connect."
            }
        }
        return @{
            available = $true
            connected = $false
            hasPresentation = $false
            message = "Open a PowerPoint deck to connect."
        }
    }

    $slideNumber = 0
    $slideCount = 0
    $clickIndex = 0
    $clickCount = 0
    $clickStateAvailable = $true
    $blackScreen = $false
    $laserEnabled = $false
    try { $slideNumber = [int]$view.CurrentShowPosition } catch {}
    try { $slideCount = [int]$script:presentation.Slides.Count } catch {}
    try { $clickIndex = [int]$view.GetClickIndex() } catch { $clickStateAvailable = $false }
    try { $clickCount = [int]$view.GetClickCount() } catch { $clickStateAvailable = $false }
    try { $blackScreen = ([int]$view.State -eq 3) } catch {}
    try { $laserEnabled = [bool]$view.LaserPointerEnabled } catch {}

    return @{
        available = $true
        connected = $true
        hasPresentation = $true
        message = "PowerPoint slideshow connected."
        fileName = [string]$script:presentation.Name
        slideNumber = $slideNumber
        slideCount = $slideCount
        clickIndex = $clickIndex
        clickCount = $clickCount
        clickStateAvailable = $clickStateAvailable
        blackScreen = $blackScreen
        laserEnabled = $laserEnabled
    }
}

function Invoke-PowerPointNextStep {
    $view = Get-ActiveSlideShowView
    if (-not $view) { throw "Open a PowerPoint slideshow first." }
    $clickIndex = 0
    $clickCount = 0
    try { $clickIndex = [int]$view.GetClickIndex() } catch {}
    try { $clickCount = [int]$view.GetClickCount() } catch {}

    # PowerPoint uses -1 for the point before automatic animations.
    if ($clickIndex -eq -1) {
        $view.GotoClick(0)
    } elseif ($clickIndex -ge 0 -and $clickIndex -lt $clickCount) {
        $view.GotoClick($clickIndex + 1)
    } else {
        $view.Next()
    }
}

function Invoke-PowerPointPreviousStep {
    $view = Get-ActiveSlideShowView
    if (-not $view) { throw "Open a PowerPoint slideshow first." }
    $clickIndex = 0
    try { $clickIndex = [int]$view.GetClickIndex() } catch {}
    if ($clickIndex -gt 0) {
        $view.GotoClick($clickIndex - 1)
    } else {
        $view.Previous()
    }
}

function Open-PowerPointDeck {
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialogOwner = New-Object System.Windows.Forms.Form
    $dialog.Title = "Choose a PowerPoint presentation"
    $dialog.Filter = "PowerPoint presentations (*.pptx;*.pptm;*.ppt;*.ppsx;*.ppsm;*.pps)|*.pptx;*.pptm;*.ppt;*.ppsx;*.ppsm;*.pps"
    $dialog.Multiselect = $false
    $dialog.CheckFileExists = $true
    $dialog.RestoreDirectory = $true

    $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $dialogOwner.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
    $dialogOwner.ShowInTaskbar = $false
    $dialogOwner.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
    $dialogOwner.Location = [System.Drawing.Point]::new([int]($screen.Left + $screen.Width / 2), [int]($screen.Top + $screen.Height / 2))
    $dialogOwner.Size = [System.Drawing.Size]::new(1, 1)
    $dialogOwner.Opacity = 0
    $dialogOwner.TopMost = $true

    try {
        $dialogOwner.Show()
        if ($dialog.ShowDialog($dialogOwner) -ne [System.Windows.Forms.DialogResult]::OK) {
            return @{ ok = $false; cancelled = $true; message = "No presentation selected." }
        }

        if (-not $script:application) {
            try {
                $script:application = [System.Runtime.InteropServices.Marshal]::GetActiveObject("PowerPoint.Application")
            } catch {
                $script:application = New-Object -ComObject PowerPoint.Application
            }
        }

        if ($script:slideShowWindow) {
            try { $script:slideShowWindow.View.Exit() } catch {}
        }
        if ($script:presentation) {
            try { $script:presentation.Close() } catch {}
        }

        $script:application.Visible = -1
        $script:presentation = $script:application.Presentations.Open($dialog.FileName, -1, 0, -1)
        $script:slideShowWindow = $script:presentation.SlideShowSettings.Run()
        return @{ ok = $true; message = "PowerPoint slideshow started."; status = (Get-BridgeStatus) }
    } catch {
        $script:application = $null
        $script:presentation = $null
        $script:slideShowWindow = $null
        return @{ ok = $false; message = "Could not open the presentation in PowerPoint: $($_.Exception.Message)" }
    } finally {
        $dialog.Dispose()
        $dialogOwner.Close()
        $dialogOwner.Dispose()
    }
}

function Set-PowerPointPointer {
    param([double]$X, [double]$Y, [bool]$Click)

    $view = Get-ActiveSlideShowView
    if (-not $view) { throw "Open a PowerPoint slideshow first." }

    $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $safeX = [Math]::Max(0.0, [Math]::Min(1.0, $X))
    $safeY = [Math]::Max(0.0, [Math]::Min(1.0, $Y))
    $pixelX = $screen.Left + [int][Math]::Round($safeX * ($screen.Width - 1))
    $pixelY = $screen.Top + [int][Math]::Round($safeY * ($screen.Height - 1))
    [void][AirPointMouse]::SetCursorPos($pixelX, $pixelY)
    if ($Click) {
        Start-Sleep -Milliseconds 25
        [AirPointMouse]::Click()
    }
}

function Invoke-BridgeRoute {
    param([string]$Path, [System.Uri]$RequestUri)

    switch ($Path) {
        "/api/status" {
            return @{ code = 200; text = "OK"; body = (Get-BridgeStatus) }
        }
        "/api/open" {
            $result = Open-PowerPointDeck
            $code = if ($result.ok -or $result.cancelled) { 200 } else { 500 }
            $text = if ($code -eq 200) { "OK" } else { "Internal Server Error" }
            return @{ code = $code; text = $text; body = $result }
        }
        "/api/connect" {
            $application = Get-ActivePowerPointApplication
            if (-not $application) {
                return @{ code = 409; text = "Conflict"; body = @{ ok = $false; message = "Open desktop PowerPoint and a presentation first." } }
            }
            if (Attach-RunningSlideShow) {
                return @{ code = 200; text = "OK"; body = @{ ok = $true; status = (Get-BridgeStatus) } }
            }

            $activePresentation = $null
            try { $activePresentation = $application.ActivePresentation } catch {}
            if (-not $activePresentation) {
                return @{ code = 409; text = "Conflict"; body = @{ ok = $false; message = "PowerPoint is open, but no presentation is active. Open a deck first." } }
            }

            try {
                $script:presentation = $activePresentation
                $script:slideShowWindow = $activePresentation.SlideShowSettings.Run()
                if (-not $script:slideShowWindow) { [void](Attach-RunningSlideShow) }
                $status = Get-BridgeStatus
                if (-not $status.connected) { throw "PowerPoint did not start the slideshow." }
                return @{ code = 200; text = "OK"; body = @{ ok = $true; status = $status } }
            } catch {
                $script:slideShowWindow = $null
                $script:presentation = $null
                return @{ code = 500; text = "Internal Server Error"; body = @{ ok = $false; message = "Could not start the open presentation: $($_.Exception.Message)" } }
            }
        }
        "/api/next" {
            $view = Get-ActiveSlideShowView
            if (-not $view) { return @{ code = 409; text = "Conflict"; body = @{ ok = $false; message = "Open a PowerPoint slideshow first." } } }
            Invoke-PowerPointNextStep
            return @{ code = 200; text = "OK"; body = @{ ok = $true; status = (Get-BridgeStatus) } }
        }
        "/api/previous" {
            $view = Get-ActiveSlideShowView
            if (-not $view) { return @{ code = 409; text = "Conflict"; body = @{ ok = $false; message = "Open a PowerPoint slideshow first." } } }
            Invoke-PowerPointPreviousStep
            return @{ code = 200; text = "OK"; body = @{ ok = $true; status = (Get-BridgeStatus) } }
        }
        "/api/blackout" {
            $view = Get-ActiveSlideShowView
            if (-not $view) { return @{ code = 409; text = "Conflict"; body = @{ ok = $false; message = "Open a PowerPoint slideshow first." } } }
            if ([int]$view.State -eq 3) { $view.State = 1 } else { $view.State = 3 }
            return @{ code = 200; text = "OK"; body = @{ ok = $true; status = (Get-BridgeStatus) } }
        }
        "/api/laser" {
            $view = Get-ActiveSlideShowView
            if (-not $view) { return @{ code = 409; text = "Conflict"; body = @{ ok = $false; message = "Open a PowerPoint slideshow first." } } }
            $enabled = $RequestUri.Query -match '(?:^|[?&])enabled=(?:true|1)(?:&|$)'
            $view.LaserPointerEnabled = [bool]$enabled
            return @{ code = 200; text = "OK"; body = @{ ok = $true; status = (Get-BridgeStatus) } }
        }
        { $_ -eq "/api/pointer" -or $_ -eq "/api/click" } {
            $queryValues = @{}
            foreach ($part in $RequestUri.Query.TrimStart('?').Split('&')) {
                $separator = $part.IndexOf("=")
                if ($separator -ge 0) {
                    $name = [Uri]::UnescapeDataString($part.Substring(0, $separator))
                    $value = [Uri]::UnescapeDataString($part.Substring($separator + 1))
                    $queryValues[$name] = $value
                }
            }
            $xText = [string]$queryValues["x"]
            $yText = [string]$queryValues["y"]
            $x = 0.5
            $y = 0.5
            if (-not [double]::TryParse($xText, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$x) -or
                -not [double]::TryParse($yText, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$y)) {
                return @{ code = 400; text = "Bad Request"; body = @{ ok = $false; message = "Pointer coordinates are invalid." } }
            }
            $isClick = $Path -eq "/api/click"
            try {
                Set-PowerPointPointer -X $x -Y $y -Click $isClick
                return @{ code = 200; text = "OK"; body = @{ ok = $true } }
            } catch {
                return @{ code = 409; text = "Conflict"; body = @{ ok = $false; message = $_.Exception.Message } }
            }
        }
        default {
            return @{ code = 404; text = "Not Found"; body = @{ ok = $false; message = "Unknown PowerPoint bridge command." } }
        }
    }
}

try {
    $listener.Start()
    while ($true) {
        if ($ParentProcessId -gt 0 -and -not (Get-Process -Id $ParentProcessId -ErrorAction SilentlyContinue)) { break }
        if (-not $listener.Pending()) {
            Start-Sleep -Milliseconds 250
            continue
        }
        $client = $listener.AcceptTcpClient()
        $stream = $client.GetStream()
        try {
            $headerBuffer = New-Object System.IO.MemoryStream
            $headerEndFound = $false
            while ($headerBuffer.Length -lt 32768) {
                $byteValue = $stream.ReadByte()
                if ($byteValue -lt 0) { break }
                $headerBuffer.WriteByte([byte]$byteValue)
                $bytes = $headerBuffer.ToArray()
                $length = $bytes.Length
                if ($length -ge 4 -and $bytes[$length - 4] -eq 13 -and $bytes[$length - 3] -eq 10 -and $bytes[$length - 2] -eq 13 -and $bytes[$length - 1] -eq 10) {
                    $headerEndFound = $true
                    break
                }
            }

            if (-not $headerEndFound) {
                Send-JsonResponse -Stream $stream -StatusCode 400 -StatusText "Bad Request" -Payload @{ ok = $false; message = "Invalid request." } -Origin ""
                continue
            }

            $headerText = [System.Text.Encoding]::ASCII.GetString($headerBuffer.ToArray())
            $headerLines = $headerText -split "`r`n"
            $requestLine = $headerLines[0] -split " "
            if ($requestLine.Length -lt 2) { continue }
            $requestUri = [System.Uri]("http://127.0.0.1$($requestLine[1])")
            $headers = @{}
            foreach ($line in ($headerLines | Select-Object -Skip 1)) {
                $separator = $line.IndexOf(":")
                if ($separator -gt 0) { $headers[$line.Substring(0, $separator).Trim().ToLowerInvariant()] = $line.Substring($separator + 1).Trim() }
            }
            $origin = [string]$headers["origin"]
            if ($script:allowedOrigins -notcontains $origin) {
                Send-JsonResponse -Stream $stream -StatusCode 403 -StatusText "Forbidden" -Payload @{ ok = $false; message = "Origin not allowed." } -Origin ""
                continue
            }

            if ($requestLine[0] -eq "OPTIONS") {
                $body = @{ ok = $true }
                Send-JsonResponse -Stream $stream -StatusCode 200 -StatusText "OK" -Payload $body -Origin $origin
                continue
            }

            if ($requestLine[0] -ne "GET") {
                Send-JsonResponse -Stream $stream -StatusCode 405 -StatusText "Method Not Allowed" -Payload @{ ok = $false; message = "Only GET requests are supported." } -Origin $origin
                continue
            }

            $result = Invoke-BridgeRoute -Path $requestUri.AbsolutePath.ToLowerInvariant() -RequestUri $requestUri
            Send-JsonResponse -Stream $stream -StatusCode $result.code -StatusText $result.text -Payload $result.body -Origin $origin
        } catch {
            try { Send-JsonResponse -Stream $stream -StatusCode 500 -StatusText "Internal Server Error" -Payload @{ ok = $false; message = $_.Exception.Message } -Origin "" } catch {}
        } finally {
            try { $headerBuffer.Dispose() } catch {}
            try { $stream.Dispose() } catch {}
            try { $client.Dispose() } catch {}
        }
    }
} finally {
    $listener.Stop()
}
