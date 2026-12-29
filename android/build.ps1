param(
    [string]$Platform = "$env:ANDROID_HOME/platforms/android-35",
    [string]$Tools = "$env:ANDROID_HOME/build-tools/35.0.0"
)
$ErrorActionPreference = 'Stop'
function Invoke-CheckedTool($Tool) {
    & $Tool @args
    if ($LASTEXITCODE -ne 0) { throw "Build failed at $Tool" }
}
$jdk = "$env:JAVA_HOME/bin"
$jar = "$Platform/android.jar"
$out = "$PSScriptRoot/out/$([guid]::NewGuid())"
$apk = "$out/Relay.apk"
New-Item -ItemType Directory -Path "$out/res/drawable-nodpi","$out/classes","$out/test" | Out-Null
Copy-Item "$PSScriptRoot/../web/512.png" "$out/res/drawable-nodpi/relay.png"
Push-Location $PSScriptRoot
try {
    Invoke-CheckedTool "$jdk/javac" -encoding UTF-8 -d "$out/test" Transfer.java TransferTest.java
    Invoke-CheckedTool "$jdk/java" -cp "$out/test" io.github.shifancp.relay.TransferTest
    Invoke-CheckedTool "$jdk/javac" -encoding UTF-8 --release 8 -classpath $jar -d "$out/classes" MainActivity.java CopyService.java Transfer.java Relay.java
    Invoke-CheckedTool "$jdk/jar" cf "$out/classes.jar" -C "$out/classes" .
    Invoke-CheckedTool "$jdk/java" -cp "$Tools/lib/d8.jar" com.android.tools.r8.D8 --min-api 26 --lib $jar --output $out "$out/classes.jar"
    Invoke-CheckedTool "$Tools/aapt2" compile --dir "$out/res" -o "$out/res.zip"
    Invoke-CheckedTool "$Tools/aapt2" link -o "$out/raw.apk" -I $jar --manifest AndroidManifest.xml "$out/res.zip"
    Set-Location $out
    Invoke-CheckedTool "$Tools/aapt" add raw.apk classes.dex
    Invoke-CheckedTool "$Tools/zipalign" -f 4 raw.apk unsigned.apk
    if (!$env:RELAY_KEYSTORE -or !$env:RELAY_SIGN_PASSWORD) { throw 'Set RELAY_KEYSTORE and RELAY_SIGN_PASSWORD for APK signing.' }
    Invoke-CheckedTool "$jdk/java" -jar "$Tools/lib/apksigner.jar" sign --ks $env:RELAY_KEYSTORE --ks-pass env:RELAY_SIGN_PASSWORD --out $apk unsigned.apk
    Invoke-CheckedTool "$jdk/java" -jar "$Tools/lib/apksigner.jar" verify --verbose --print-certs $apk
    Invoke-CheckedTool "$Tools/zipalign" -c 4 $apk
    Copy-Item $apk "$PSScriptRoot/out/Relay.apk" -Force
} finally { Pop-Location }
