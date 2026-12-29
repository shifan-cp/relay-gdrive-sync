$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    New-Item -ItemType Directory -Force -Path ../android/out | Out-Null
    $out = '..\android\out\Relay-Setup-0.4.3.exe'
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:anycpu /optimize+ /win32icon:Relay.ico /resource:Relay.ico,Relay.ico /reference:Microsoft.CSharp.dll /reference:System.Runtime.Serialization.dll "/out:$out" Setup.cs
    if ($LASTEXITCODE) { throw 'Windows compilation failed.' }
    Add-Type -AssemblyName System.Drawing
    $icon = [Drawing.Icon]::ExtractAssociatedIcon((Resolve-Path $out).Path)
    if (!$icon) { throw 'Missing Windows application icon.' }
    $icon.Dispose()
    Get-FileHash $out
} finally {
    Pop-Location
}
