# Installs Ciphwren Desktop on Windows from its GitHub releases (the latest one), or updates it: downloads
# the program, checks its checksum, puts it in %LOCALAPPDATA%\Programs\Ciphwren Desktop with a Start menu
# shortcut, and starts its server now and at every login. Nothing needs administrator rights. The window
# opens in Edge (always there), or in Chromium, Chrome or Brave when one is installed, or Firefox. In PowerShell:
#
#   irm https://raw.githubusercontent.com/ciphwren/ciphwren-desktop/main/desktop/get.ps1 | iex
#
# Options, set before that line in the same window (they apply to that one run; what isn't given stays
# as it was installed):
#   $env:VERSION = "1.2.0"      a given version
#   $env:FORCE = "1"            install it again even when it's that version already (with UNINSTALL: don't ask)
#   $env:SERVICE = "no"         don't start the server at login: opening the app starts it
#   $env:PORT = "8093"          another port on localhost (default 8092)
#   $env:BROWSER = "chrome"     the browser: chromium, chrome, brave, edge, firefox, or the path to its program
#   $env:PROFILE = "shared"     open it in the browser's usual profile (default: own, a profile of its own)
#   $env:LOW_MEMORY = "0"       without the flags that make Chromium-based browsers use less memory
#   $env:UNINSTALL = "1"        remove it, with the window's browser profile (it asks first)
# RELEASES (default: the repository's releases on GitHub) is where the files are downloaded from,
# VERSION's files being in RELEASES/download/vVERSION/. See desktop/README.md in the repository.
#
# Run through iex, so it never calls exit (that would close the window): errors are thrown.

# All in a function that's only called at the end, so that nothing runs if the download of this
# script breaks off
function Install-CiphwrenDesktop {
    $ErrorActionPreference = 'Stop'
    # Invoke-WebRequest's progress bar makes downloads many times slower in Windows PowerShell
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    # The options are for this run only: $env: variables last as long as the window, and a later plain run
    # mustn't uninstall again or stay on a version
    $names = 'UNINSTALL', 'FORCE', 'SERVICE', 'VERSION', 'PORT', 'BROWSER', 'PROFILE', 'LOW_MEMORY'
    $options = @{}
    foreach ($name in $names) {
        $options[$name] = [Environment]::GetEnvironmentVariable($name)
        Remove-Item "Env:$name" -ErrorAction SilentlyContinue
    }
    $force = $options.FORCE -eq '1'
    $version = $options.VERSION

    $releases = if ($env:RELEASES) { $env:RELEASES.TrimEnd('/') } else { 'https://github.com/ciphwren/ciphwren-desktop/releases' }
    $dir = Join-Path $env:LOCALAPPDATA 'Programs\Ciphwren Desktop'
    $exe = Join-Path $dir 'ciphwren-desktop.exe'
    $versionFile = Join-Path $dir 'VERSION'
    $dataDir = Join-Path $env:LOCALAPPDATA 'Ciphwren Desktop'
    $startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Ciphwren Desktop.lnk'
    $startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'Ciphwren Desktop.lnk'

    if ($options.UNINSTALL -eq '1') {
        $profiles = @('profile', 'profile-firefox') | Where-Object { Test-Path -LiteralPath (Join-Path $dataDir $_) }
        if ($profiles -and -not $force -and -not [Console]::IsInputRedirected) {
            Write-Host "This also removes the window's browser profile, with the changes that aren't synced yet."
            $answer = Read-Host "Sync in the app first (e.g. press Sync while online). Remove it? [y/N]"
            if ($answer -notmatch '^(y|yes)$') {
                Write-Host 'Nothing was removed'
                return
            }
        }
        Stop-CiphwrenDesktop $dir
        foreach ($file in @($startup, $startMenu)) {
            if (Test-Path -LiteralPath $file) {
                Remove-Item -LiteralPath $file -Force
            }
        }
        foreach ($folder in @($dir, $dataDir)) {
            if (Test-Path -LiteralPath $folder) {
                Remove-Item -LiteralPath $folder -Recurse -Force
                Write-Host "Removed $folder"
            }
        }
        Write-Host "Removed Ciphwren Desktop, with the app window's own browser profile. A browser it was opened in"
        Write-Host "with PROFILE=shared (or by its address) still has the login and the synced data for the app's"
        Write-Host "address until you clear that site's data."
        return
    }

    if (-not [Environment]::Is64BitOperatingSystem) {
        throw "There's no Ciphwren Desktop program for 32-bit Windows"
    }

    if (-not $version) {
        # The latest release's page redirects to its tag (this needs no API, which has rate limits)
        $request = [Net.WebRequest]::Create("$releases/latest")
        $request.Method = 'HEAD'
        try {
            $response = $request.GetResponse()
        } catch {
            throw "Couldn't find the latest release at ${releases}: $($_.Exception.Message)"
        }
        $latest = $response.ResponseUri.AbsoluteUri
        $response.Close()
        if ($latest -notmatch '/tag/([^/]+)$') {
            throw "There's no release at $releases yet"
        }
        $version = $Matches[1]
    }
    $version = $version -replace '^v', ''
    if ($version -notmatch '^[A-Za-z0-9._-]+$') {
        throw "`"$version`" isn't a version"
    }

    if ((Test-Path -LiteralPath $exe) -and (Test-Path -LiteralPath $versionFile) -and -not $force -and
        (Get-Content -LiteralPath $versionFile -TotalCount 1) -eq $version) {
        Write-Host "Ciphwren Desktop $version is installed already (`$env:FORCE = `"1`" installs it again)"
        return
    }

    $file = "ciphwren-desktop-$version-windows-x64.zip"
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("ciphwren-desktop-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $tmp | Out-Null
    try {
        Write-Host "Downloading Ciphwren Desktop $version"
        $download = Join-Path $tmp $file
        $sum = "$download.sha256"
        try {
            Invoke-WebRequest -UseBasicParsing -Uri "$releases/download/v$version/$file" -OutFile $download
        } catch {
            throw "Couldn't download $file from ${releases}: $($_.Exception.Message)"
        }
        try {
            Invoke-WebRequest -UseBasicParsing -Uri "$releases/download/v$version/$file.sha256" -OutFile $sum
        } catch {
            throw "Couldn't download its checksum, ${file}.sha256: $($_.Exception.Message)"
        }
        $expected = ((Get-Content -LiteralPath $sum -TotalCount 1) -split '\s+')[0].ToLower()
        $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $download).Hash.ToLower()
        if (-not $expected -or $expected -ne $actual) {
            throw "The download doesn't match its checksum, it wasn't installed"
        }
        $unpacked = Join-Path $tmp 'unpacked'
        Expand-Archive -LiteralPath $download -DestinationPath $unpacked
        $new = Join-Path $unpacked 'ciphwren-desktop'
        if (-not (Test-Path -LiteralPath (Join-Path $new 'ciphwren-desktop.exe'))) {
            throw "The download isn't a release of Ciphwren Desktop"
        }

        # The settings: the ones given, the others stay (the program keeps them in its data folder)
        $arguments = @('--configure')
        foreach ($option in @(@('PORT', '--port'), @('BROWSER', '--browser'), @('PROFILE', '--profile'), @('LOW_MEMORY', '--low-memory'))) {
            if ($options[$option[0]]) {
                $arguments += $option[1], ('"' + $options[$option[0]] + '"')
            }
        }
        $configured = Start-Process -FilePath (Join-Path $new 'ciphwren-desktop.exe') -ArgumentList $arguments -Wait -PassThru -WindowStyle Hidden
        if ($configured.ExitCode -ne 0) {
            throw "Those settings aren't right; see $(Join-Path $dataDir 'serve.log')"
        }
        $settings = Get-Content -Raw -LiteralPath (Join-Path $dataDir 'settings.json') | ConvertFrom-Json
        $port = [int]$settings.port
        # The running server serves the old version's files and keeps them locked, so it's stopped
        # (and started again below)
        Stop-CiphwrenDesktop $dir
        if (Test-Port $port) {
            throw "Another program uses port $port; install it on another one, e.g. with `$env:PORT = `"$($port + 1)`""
        }

        if (Test-Path -LiteralPath $dir) {
            Remove-Item -LiteralPath $dir -Recurse -Force
        }
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dir) | Out-Null
        Move-Item -LiteralPath $new -Destination $dir
        Get-ChildItem -LiteralPath $dir -Recurse -File | Unblock-File
        Set-Content -LiteralPath $versionFile -Value $version
        Write-Host "Installed $dir"
    } finally {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }

    New-Shortcut $startMenu $exe '' $dir
    if ($options.SERVICE -eq 'no') {
        if (Test-Path -LiteralPath $startup) {
            Remove-Item -LiteralPath $startup -Force
        }
        Write-Host 'The server isn''t started at login: opening the app starts it (it then keeps running until you log out).'
    } else {
        New-Shortcut $startup $exe '--serve' $dir
        Start-Process -FilePath $exe -ArgumentList '--serve' -WorkingDirectory $dir
        $answered = $false
        for ($i = 0; $i -lt 30 -and -not $answered; $i++) {
            Start-Sleep -Seconds 1
            $answered = Test-Port $port
        }
        if (-not $answered) {
            throw "The server didn't start, see $(Join-Path $dataDir 'serve.log')"
        }
        Write-Host "The server runs on http://localhost:$port, and starts at every login"
    }
    Write-Host ''
    Write-Host 'Open "Ciphwren Desktop" from the Start menu.'
    Write-Host 'To update it later, run this installer again. To remove it: $env:UNINSTALL = "1" before the same line.'
}

# Stops the copies of the program that run from the install folder (the server, and the launcher if it's
# still starting the window)
function Stop-CiphwrenDesktop($dir) {
    $running = @(Get-Process -Name 'ciphwren-desktop' -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -and $_.Path.StartsWith($dir + '\', [StringComparison]::OrdinalIgnoreCase) })
    if ($running.Count -gt 0) {
        $running | Stop-Process -Force -ErrorAction SilentlyContinue
        $running | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
        Write-Host 'Stopped the running Ciphwren Desktop'
    }
}

# Whether something listens on the port
function Test-Port($port) {
    $client = New-Object Net.Sockets.TcpClient
    try {
        $client.Connect('127.0.0.1', $port)
        return $true
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function New-Shortcut($path, $target, $arguments, $workingDirectory) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $path) | Out-Null
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($path)
    $shortcut.TargetPath = $target
    $shortcut.Arguments = $arguments
    $shortcut.WorkingDirectory = $workingDirectory
    $shortcut.Description = 'Ciphwren Desktop: calendar, tasks, notes, bookmarks and contacts, end-to-end encrypted'
    $shortcut.Save()
}

Install-CiphwrenDesktop
