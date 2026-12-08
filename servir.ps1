# Servidor local simples para testar o app (o modo instalável e o uso offline precisam de http, não de file://).
# Uso:  powershell -ExecutionPolicy Bypass -File .\servir.ps1 [porta]
# Abra http://localhost:8080 no computador. Para abrir no celular, use o endereço da rede mostrado abaixo
# (celular e computador no mesmo Wi-Fi). Para instalar como app no celular é preciso https, veja o README.
param([int]$Porta = 8080)

$raiz = Split-Path -Parent $MyInvocation.MyCommand.Path
$tipos = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.webmanifest' = 'application/manifest+json'; '.json' = 'application/json'; '.png' = 'image/png'; '.svg' = 'image/svg+xml'
}
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://+:$Porta/")
try { $l.Start() } catch { $l = New-Object System.Net.HttpListener; $l.Prefixes.Add("http://localhost:$Porta/"); $l.Start(); Write-Host 'Sem permissão para a rede local: servindo só em localhost.' }
Write-Host "Servindo $raiz"
Write-Host "  http://localhost:$Porta"
Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.*' } | ForEach-Object { Write-Host "  http://$($_.IPAddress):$Porta" }
Write-Host 'Ctrl+C para parar.'
try {
  while ($l.IsListening) {
    $c = $l.GetContext()
    $rel = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath.TrimStart('/'))
    if ($rel -eq '') { $rel = 'index.html' }
    $arq = [IO.Path]::GetFullPath((Join-Path $raiz $rel))
    if ($arq.StartsWith($raiz) -and (Test-Path $arq -PathType Leaf)) {
      $ext = [IO.Path]::GetExtension($arq).ToLower()
      $c.Response.ContentType = if ($tipos.ContainsKey($ext)) { $tipos[$ext] } else { 'application/octet-stream' }
      $bytes = [IO.File]::ReadAllBytes($arq)
      $c.Response.ContentLength64 = $bytes.Length
      $c.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $c.Response.StatusCode = 404 }
    $c.Response.Close()
  }
} finally { $l.Stop() }
