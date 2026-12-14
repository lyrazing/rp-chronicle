param(
  [int]$Port = 18080
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Server = $null
foreach ($TryPort in @($Port, 18081, 18082, 28765, 38765)) {
  try {
    $Endpoint = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Loopback, $TryPort)
    $Candidate = New-Object System.Net.Sockets.TcpListener($Endpoint)
    $Candidate.Start()
    $Server = $Candidate
    $Port = $TryPort
    break
  } catch {
    continue
  }
}
if (-not $Server) {
  Write-Error "无法绑定本地端口，请更换端口重试。"
  exit 1
}

Write-Host "=========================================" -ForegroundColor Cyan
Write-Host " 编年史 RP (v3 PWA) 本地服务已启动" -ForegroundColor Green
Write-Host " 请打开浏览器访问: http://127.0.0.1:$Port/" -ForegroundColor Yellow
Write-Host " 按 Ctrl+C 停止服务" -ForegroundColor DarkGray
Write-Host "=========================================" -ForegroundColor Cyan

$MimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.webp' = 'image/webp'
  '.md'   = 'text/markdown; charset=utf-8'
}

try {
  while ($true) {
    $Client = $Server.AcceptTcpClient()
    try {
      $Stream = $Client.GetStream()
      $Reader = New-Object System.IO.StreamReader($Stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)
      $RequestLine = $Reader.ReadLine()
      if ([string]::IsNullOrWhiteSpace($RequestLine)) { continue }
      $ContentLength = 0
      while ($true) {
        $HeaderLine = $Reader.ReadLine()
        if ([string]::IsNullOrEmpty($HeaderLine)) { break }
        if ($HeaderLine -match '^Content-Length:\s*(\d+)') {
          $ContentLength = [int]$Matches[1]
        }
      }

      $Parts = $RequestLine.Split(' ')
      $Method = if ($Parts.Length -ge 1) { $Parts[0].ToUpperInvariant() } else { 'GET' }
      $RawPath = if ($Parts.Length -ge 2) { $Parts[1] } else { '/' }
      $PathOnly = ($RawPath -split '\?')[0].TrimStart('/')

      if ($Method -eq 'POST' -and $PathOnly -eq 'api/fetch-models') {
        $Buf = New-Object char[] $ContentLength
        $ReadTotal = 0
        while ($ReadTotal -lt $ContentLength) {
          $n = $Reader.Read($Buf, $ReadTotal, $ContentLength - $ReadTotal)
          if ($n -le 0) { break }
          $ReadTotal += $n
        }
        $ReqJson = (-join $Buf) | ConvertFrom-Json
        try {
          $Hdrs = @{}
          if ($ReqJson.headers) {
            foreach ($p in $ReqJson.headers.PSObject.Properties) { $Hdrs[$p.Name] = [string]$p.Value }
          }
          $Upstream = Invoke-WebRequest -Uri $ReqJson.url -Headers $Hdrs -UseBasicParsing -TimeoutSec 20
          $Body = [System.Text.Encoding]::UTF8.GetBytes($Upstream.Content)
          $Headers = "HTTP/1.1 200 OK`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($Body.Length)`r`nConnection: close`r`n`r`n"
        } catch {
          $ErrObj = @{ error = $_.Exception.Message } | ConvertTo-Json -Compress
          $Body = [System.Text.Encoding]::UTF8.GetBytes($ErrObj)
          $Headers = "HTTP/1.1 502 Bad Gateway`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($Body.Length)`r`nConnection: close`r`n`r`n"
        }
        $HeaderBytes = [System.Text.Encoding]::ASCII.GetBytes($Headers)
        $Stream.Write($HeaderBytes, 0, $HeaderBytes.Length)
        $Stream.Write($Body, 0, $Body.Length)
        $Stream.Flush()
        continue
      }

      if ([string]::IsNullOrEmpty($PathOnly)) { $PathOnly = 'index.html' }
      $PathOnly = [System.Uri]::UnescapeDataString($PathOnly)
      $FullPath = Join-Path $Root ($PathOnly -replace '/', '\')

      if ((Test-Path $FullPath -PathType Leaf)) {
        $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
        $ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { 'application/octet-stream' }
        $Body = [System.IO.File]::ReadAllBytes($FullPath)
        $Headers = "HTTP/1.1 200 OK`r`nContent-Type: $ContentType`r`nContent-Length: $($Body.Length)`r`nCache-Control: no-cache`r`nConnection: close`r`n`r`n"
        $HeaderBytes = [System.Text.Encoding]::ASCII.GetBytes($Headers)
        $Stream.Write($HeaderBytes, 0, $HeaderBytes.Length)
        $Stream.Write($Body, 0, $Body.Length)
      } else {
        $Body = [System.Text.Encoding]::UTF8.GetBytes("Not Found: $PathOnly")
        $Headers = "HTTP/1.1 404 Not Found`r`nContent-Type: text/plain; charset=utf-8`r`nContent-Length: $($Body.Length)`r`nConnection: close`r`n`r`n"
        $HeaderBytes = [System.Text.Encoding]::ASCII.GetBytes($Headers)
        $Stream.Write($HeaderBytes, 0, $HeaderBytes.Length)
        $Stream.Write($Body, 0, $Body.Length)
      }
      $Stream.Flush()
    } catch {
      # ignore individual broken sockets
    } finally {
      $Client.Close()
    }
  }
} finally {
  $Server.Stop()
}
