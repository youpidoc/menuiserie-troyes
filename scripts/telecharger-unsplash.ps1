# Rapatrie en local les photos Unsplash servies par leur CDN,
# puis remplace les URL distantes par des chemins locaux dans index.html.
#
# À lancer UNE SEULE FOIS, depuis la racine du dépôt, dans PowerShell :
#     powershell -ExecutionPolicy Bypass -File scripts\telecharger-unsplash.ps1
#
# Puis vérifier le rendu et commiter :
#     git add -A ; git commit -m "Photos Unsplash hébergées en local" ; git push

$ErrorActionPreference = 'Stop'
$racine = Split-Path -Parent $PSScriptRoot
Set-Location $racine

$dossier = Join-Path $racine 'assets\img\unsplash'
New-Item -ItemType Directory -Force -Path $dossier | Out-Null

$html = Get-Content 'index.html' -Raw -Encoding UTF8

# Toutes les URL Unsplash présentes dans la page, en une seule passe
$urls = [regex]::Matches($html, 'https://images\.unsplash\.com/photo-[0-9a-f\-]+\?[^"'']+') |
        ForEach-Object { $_.Value } | Sort-Object -Unique

Write-Host "→ $($urls.Count) photos à télécharger."
$echecs = 0

foreach ($url in $urls) {
    # photo-1768341190103-23aacdef9cd7?w=300... -> photo-1768341190103-23aacdef9cd7-300.jpg
    $id     = [regex]::Match($url, 'photo-[0-9a-f\-]+').Value
    $largeur= [regex]::Match($url, 'w=(\d+)').Groups[1].Value
    $nom    = "$id-$largeur.jpg"
    $chemin = Join-Path $dossier $nom

    if (Test-Path $chemin) { Write-Host "   = déjà présent : $nom"; continue }

    try {
        Invoke-WebRequest -Uri $url -OutFile $chemin -UseBasicParsing -TimeoutSec 60
        Write-Host "   OK $nom"
        $html = $html.Replace($url, "/assets/img/unsplash/$nom")
    } catch {
        Write-Host "   ECHEC $url" -ForegroundColor Red
        if (Test-Path $chemin) { Remove-Item $chemin }
        $echecs++
    }
}

if ($echecs -gt 0) {
    Write-Host ""
    Write-Host "$echecs photo(s) non recuperee(s) : leurs URL restent distantes." -ForegroundColor Yellow
}

Set-Content 'index.html' -Value $html -Encoding UTF8 -NoNewline
Write-Host ""
Write-Host "Termine. index.html pointe desormais vers /assets/img/unsplash."
Write-Host "Verifie le rendu en local avant de commiter :  python -m http.server 8000"
