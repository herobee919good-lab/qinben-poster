[CmdletBinding()]
param(
    [string]$VersionName = '0.6.0',
    [int]$VersionCode = 11,
    [string]$OutputDir = 'draft-apk-v0.6.0-from-root',
    [string]$UpdateManifestUrl = '',
    [switch]$DebugBuild,
    [switch]$SkipWeb
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Push-Location -LiteralPath $root
$androidDir = Join-Path $root 'android'
$buildDir = Join-Path $root 'build'
if ([string]::IsNullOrWhiteSpace($VersionName) -or $VersionName -notmatch '^\d+\.\d+\.\d+$') {
    throw "Invalid VersionName: $VersionName"
}
if ($VersionCode -le 0) {
    throw "Invalid VersionCode: $VersionCode"
}
if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    throw 'OutputDir must not be empty.'
}
$versionName = $VersionName
$versionCode = $VersionCode
$outDir = if ([System.IO.Path]::IsPathRooted($OutputDir)) {
    [System.IO.Path]::GetFullPath($OutputDir)
} else {
    Join-Path $root $OutputDir
}
$minSdk = 29
$targetSdk = 36
$projectRoot = Split-Path $root -Parent
$rootHtmlPath = Join-Path $projectRoot '亲本画报.html'
if (-not (Test-Path -LiteralPath $rootHtmlPath -PathType Leaf)) {
    throw "Root HTML not found: $rootHtmlPath"
}
$rootHtmlPath = (Resolve-Path -LiteralPath $rootHtmlPath).Path
$sourceHashBefore = (Get-FileHash -LiteralPath $rootHtmlPath -Algorithm SHA256).Hash.ToLowerInvariant()
Write-Output ("Source HTML: " + $rootHtmlPath)
Write-Output ("Source SHA-256: " + $sourceHashBefore)

$updateConfigPath = Join-Path $root 'update-config.json'
if (-not (Test-Path -LiteralPath $updateConfigPath)) {
    throw 'update-config.json is missing; it is required to configure the GitHub update source.'
}
$updateConfig = Get-Content -LiteralPath $updateConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
$releaseRepository = [string]$updateConfig.releaseRepository
if ($releaseRepository -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') {
    throw "Invalid releaseRepository in update-config.json: $releaseRepository"
}
$manifestUrl = if ([string]::IsNullOrWhiteSpace($UpdateManifestUrl)) {
    [string]$updateConfig.manifestUrl
} else {
    $UpdateManifestUrl
}
if ($manifestUrl -notmatch '^https://' -or $manifestUrl -match '["\\\s]') {
    throw "Invalid UpdateManifestUrl: $manifestUrl"
}
Write-Output ("Update manifest: " + $manifestUrl)
Write-Output ("Release repository: " + $releaseRepository)

function Write-Step([string]$message) {
    Write-Output ""
    Write-Output ("==> " + $message)
}

function Assert-LastExit([string]$label) {
    if ($LASTEXITCODE -ne 0) {
        throw "$label failed with exit code $LASTEXITCODE"
    }
}

function Resolve-ToolPath([string]$path) {
    if (-not $path) { return $null }
    return (Resolve-Path -LiteralPath $path).Path
}

function Find-JdkHome {
    $candidates = @()
    if ($env:QINBEN3D_JAVA_HOME) { $candidates += $env:QINBEN3D_JAVA_HOME }
    if ($env:JAVA_HOME) { $candidates += $env:JAVA_HOME }
    $localJdk = Join-Path $root '.toolchain\jdk'
    if (Test-Path -LiteralPath $localJdk) {
        $candidates += (Get-ChildItem -LiteralPath $localJdk -Directory |
            Sort-Object Name -Descending | Select-Object -ExpandProperty FullName)
    }
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath (Join-Path $candidate 'bin\javac.exe'))) {
            return (Resolve-Path -LiteralPath $candidate).Path
        }
    }
    throw 'JDK 17 was not found. Set QINBEN3D_JAVA_HOME or install it under .toolchain\jdk.'
}

function Find-BuildTools {
    if ($env:QINBEN3D_BUILD_TOOLS -and (Test-Path -LiteralPath (Join-Path $env:QINBEN3D_BUILD_TOOLS 'aapt2.exe'))) {
        return (Resolve-Path -LiteralPath $env:QINBEN3D_BUILD_TOOLS).Path
    }
    $candidates = @()
    $local = Join-Path $root '.toolchain\sdk\build-tools'
    if (Test-Path -LiteralPath $local) {
        $candidates += (Get-ChildItem -LiteralPath $local -Directory |
            Sort-Object Name -Descending | Select-Object -ExpandProperty FullName)
    }
    foreach ($sdkRoot in @($env:ANDROID_SDK_ROOT, $env:ANDROID_HOME)) {
        if ($sdkRoot -and (Test-Path -LiteralPath (Join-Path $sdkRoot 'build-tools'))) {
            $candidates += (Get-ChildItem -LiteralPath (Join-Path $sdkRoot 'build-tools') -Directory |
                Sort-Object Name -Descending | Select-Object -ExpandProperty FullName)
        }
    }
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath (Join-Path $candidate 'aapt2.exe'))) {
            return (Resolve-Path -LiteralPath $candidate).Path
        }
    }
    throw 'Android build-tools were not found. Set QINBEN3D_BUILD_TOOLS or install them under .toolchain\sdk.'
}

function Find-AndroidJar {
    $candidates = @()
    if ($env:QINBEN3D_ANDROID_JAR) { $candidates += $env:QINBEN3D_ANDROID_JAR }
    $candidates += (Join-Path $root '.toolchain\sdk\platforms\android-36\android.jar')
    foreach ($sdkRoot in @($env:ANDROID_SDK_ROOT, $env:ANDROID_HOME)) {
        if ($sdkRoot) { $candidates += (Join-Path $sdkRoot 'platforms\android-36\android.jar') }
    }
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) {
            return (Resolve-Path -LiteralPath $candidate).Path
        }
    }
    throw 'android-36/android.jar was not found. Set QINBEN3D_ANDROID_JAR or install Platform 36.'
}

$jdkHome = Find-JdkHome
$java = Join-Path $jdkHome 'bin\java.exe'
$javac = Join-Path $jdkHome 'bin\javac.exe'
$jar = Join-Path $jdkHome 'bin\jar.exe'
$keytool = Join-Path $jdkHome 'bin\keytool.exe'
$buildTools = Find-BuildTools
$androidJar = Find-AndroidJar
$aapt2 = Join-Path $buildTools 'aapt2.exe'
$d8Jar = Join-Path $buildTools 'lib\d8.jar'
$apksignerJar = Join-Path $buildTools 'lib\apksigner.jar'
$zipalign = Join-Path $buildTools 'zipalign.exe'
$lambdaStubs = Join-Path $buildTools 'core-lambda-stubs.jar'
$env:JAVA_HOME = $jdkHome
$env:ANDROID_SDK_ROOT = Split-Path (Split-Path $androidJar -Parent) -Parent
$env:ANDROID_HOME = $env:ANDROID_SDK_ROOT

if (-not $SkipWeb) {
    Write-Step 'Building the offline HTML and WebView asset'
    $builder = Join-Path $root 'web\build_web.py'
    $python = Get-Command python -ErrorAction SilentlyContinue
    if (-not $python) {
        throw 'Python was not found; install Python 3.9+ or rebuild the web asset separately.'
    }
    & $python.Source $builder
    Assert-LastExit 'Web asset build'
    $sourceHashAfterWeb = (Get-FileHash -LiteralPath $rootHtmlPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($sourceHashAfterWeb -ne $sourceHashBefore) {
        throw 'Root HTML changed while the WebView asset was being built.'
    }
}

$webAsset = Join-Path $androidDir 'assets\www\index.html'
if (-not (Test-Path -LiteralPath $webAsset)) {
    throw 'The generated WebView asset is missing.'
}
$webHtmlText = [System.IO.File]::ReadAllText($webAsset, [System.Text.Encoding]::UTF8)
$expectedVersionMeta = '<meta name="qinben-app-version" content="' + $versionName + '">'
$expectedVersionCodeMeta = '<meta name="qinben-app-version-code" content="' + $versionCode + '">'
if (-not $webHtmlText.Contains($expectedVersionMeta) -or -not $webHtmlText.Contains($expectedVersionCodeMeta)) {
    throw ("WebView asset version meta does not match build version " + $versionName + " / " + $versionCode + ". Update the qinben-app-version meta tags in the root HTML before building.")
}

$resZip = Join-Path $buildDir 'res.zip'
$baseApk = Join-Path $buildDir 'base-unsigned.apk'
$genDir = Join-Path $buildDir 'gen'
$classesDir = Join-Path $buildDir 'classes'
$classesJar = Join-Path $buildDir 'classes.jar'
$dexDir = Join-Path $buildDir 'dex'
$alignedApk = Join-Path $buildDir 'base-aligned.apk'
$outName = if ($DebugBuild) { "qinben-3d-v$versionName-debug.apk" } else { "qinben-3d-v$versionName-release.apk" }
$outApk = Join-Path $outDir $outName

foreach ($dir in @($buildDir, $outDir)) {
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
}
foreach ($dir in @($genDir, $classesDir, $dexDir)) {
    if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
}
foreach ($file in @($resZip, $baseApk, $classesJar, $alignedApk)) {
    if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
}

$manifest = Join-Path $androidDir 'AndroidManifest.xml'
$javaDir = Join-Path $androidDir 'java'

Write-Step 'Compiling Android resources'
& $aapt2 compile --dir 'android\res' -o 'build\res.zip'
Assert-LastExit 'aapt2 compile'

Write-Step 'Linking manifest, resources and version'
$androidJarForAapt = if (Test-Path -LiteralPath '.toolchain\sdk\platforms\android-36\android.jar') {
    '.toolchain\sdk\platforms\android-36\android.jar'
} else {
    $androidJar
}
$linkArgs = @(
    'link',
    '-o', 'build\base-unsigned.apk',
    '-I', $androidJarForAapt,
    '--manifest', 'android\AndroidManifest.xml',
    '--java', 'build\gen',
    '--min-sdk-version', "$minSdk",
    '--target-sdk-version', "$targetSdk",
    '--version-code', "$versionCode",
    '--version-name', $versionName,
    '--auto-add-overlay'
)
if ($DebugBuild) { $linkArgs += '--debug-mode' }
$linkArgs += 'build\res.zip'
& $aapt2 @linkArgs
Assert-LastExit 'aapt2 link'

Write-Step 'Generating update configuration'
$updateConfigJava = Join-Path $genDir 'com\jiawei\qinben3d\UpdateConfig.java'
New-Item -ItemType Directory -Force -Path (Split-Path $updateConfigJava -Parent) | Out-Null
$updateConfigSource = @(
    'package com.jiawei.qinben3d;',
    '',
    'final class UpdateConfig {',
    ('    static final String MANIFEST_URL = "' + $manifestUrl + '";'),
    ('    static final String RELEASE_REPOSITORY = "' + $releaseRepository + '";'),
    '',
    '    private UpdateConfig() {}',
    '}',
    ''
) -join "`r`n"
[System.IO.File]::WriteAllText($updateConfigJava, $updateConfigSource, [System.Text.Encoding]::ASCII)

Write-Step 'Compiling Java sources'
$sources = @()
$sources += Get-ChildItem -LiteralPath $javaDir -Filter '*.java' -Recurse -File | Select-Object -ExpandProperty FullName
$sources += Get-ChildItem -LiteralPath $genDir -Filter '*.java' -Recurse -File | Select-Object -ExpandProperty FullName
$previousErrorAction = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
    & $javac -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath $androidJar -classpath $lambdaStubs -d $classesDir @sources 2>&1 |
        ForEach-Object { Write-Output $_ }
    $javacExitCode = $LASTEXITCODE
} finally {
    $ErrorActionPreference = $previousErrorAction
}
if ($javacExitCode -ne 0) {
    throw "javac failed with exit code $javacExitCode"
}

Write-Step 'Converting classes to DEX'
& $jar cf $classesJar -C $classesDir .
Assert-LastExit 'jar'
& $java -Xmx2048m -cp $d8Jar com.android.tools.r8.D8 --release --min-api $minSdk --lib $androidJar --output $dexDir $classesJar
Assert-LastExit 'd8'

Write-Step 'Packaging APK'
& $jar uf $baseApk -C $dexDir classes.dex -C $androidDir assets
Assert-LastExit 'jar update'
$apkEntries = & $jar tf $baseApk
Assert-LastExit 'jar list'
if ($apkEntries -notcontains 'assets/www/index.html') {
    throw 'Packaged APK is missing assets/www/index.html'
}
& $zipalign -f -p 4 'build\base-unsigned.apk' 'build\base-aligned.apk'
Assert-LastExit 'zipalign'

Write-Step 'Signing APK'
$keystoreDir = Join-Path $root 'keystore'
$propertiesPath = Join-Path $keystoreDir 'keystore.properties'
if (-not (Test-Path -LiteralPath $propertiesPath)) {
    throw 'keystore/keystore.properties is missing; it is required to sign the APK.'
}
$props = @{}
Get-Content -LiteralPath $propertiesPath -Encoding UTF8 | ForEach-Object {
    if ($_ -match '^\s*([^#][^=]*?)\s*=\s*(.*?)\s*$') {
        $props[$Matches[1]] = $Matches[2]
    }
}
foreach ($key in @('storeFile', 'storePassword', 'keyAlias', 'keyPassword')) {
    if (-not $props.ContainsKey($key) -or -not $props[$key]) {
        throw "keystore/keystore.properties is missing $key"
    }
}
$keystore = Join-Path $keystoreDir $props['storeFile']
if (-not (Test-Path -LiteralPath $keystore)) {
    New-Item -ItemType Directory -Force -Path $keystoreDir | Out-Null
    & $keytool -genkeypair -noprompt -keystore $keystore -storetype PKCS12 `
        -alias $props['keyAlias'] -keyalg RSA -keysize 4096 -validity 10000 `
        -storepass $props['storePassword'] -keypass $props['keyPassword'] `
        -dname 'CN=Qinben Poster 3D, OU=jiawei95, O=jiawei95, C=CN'
    Assert-LastExit 'keytool'
}

if (Test-Path -LiteralPath $outApk) { Remove-Item -LiteralPath $outApk -Force }
& $java -Xmx1024m -cp $apksignerJar com.android.apksigner.ApkSignerTool sign `
    --ks $keystore --ks-key-alias $props['keyAlias'] `
    --ks-pass ("pass:" + $props['storePassword']) `
    --key-pass ("pass:" + $props['keyPassword']) `
    --v2-signing-enabled true --v3-signing-enabled true `
    --out $outApk $alignedApk
Assert-LastExit 'apksigner sign'

Write-Step 'Verifying signature'
& $java -Xmx1024m -cp $apksignerJar com.android.apksigner.ApkSignerTool verify --verbose --print-certs $outApk
Assert-LastExit 'apksigner verify'

$apkInfo = Get-Item -LiteralPath $outApk
$hash = (Get-FileHash -LiteralPath $outApk -Algorithm SHA256).Hash.ToLowerInvariant()
$adapterPath = Join-Path $root 'web\android-adapter.js'
$sourceHash = (Get-FileHash -LiteralPath $rootHtmlPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($sourceHash -ne $sourceHashBefore) {
    throw 'Root HTML changed during the APK build.'
}
$adapterHash = (Get-FileHash -LiteralPath $adapterPath -Algorithm SHA256).Hash.ToLowerInvariant()
$htmlHash = (Get-FileHash -LiteralPath 'web\leaf3d.html' -Algorithm SHA256).Hash.ToLowerInvariant()
$webAssetHash = (Get-FileHash -LiteralPath 'android\assets\www\index.html' -Algorithm SHA256).Hash.ToLowerInvariant()
$info = [ordered]@{
    name = $outName
    package = 'com.jiawei.qinben3d'
    versionName = $versionName
    versionCode = $versionCode
    minSdk = $minSdk
    targetSdk = $targetSdk
    debug = [bool]$DebugBuild
    bytes = $apkInfo.Length
    sha256 = $hash
    sourceHtml = '亲本画报.html'
    sourceHtmlPath = $rootHtmlPath
    rootHtmlSha256 = $sourceHash
    adapterSha256 = $adapterHash
    htmlSha256 = $htmlHash
    webAssetSha256 = $webAssetHash
    updateManifestUrl = $manifestUrl
    updateReleaseRepository = $releaseRepository
    builtAt = (Get-Date).ToString('o')
}
$infoName = if ($DebugBuild) { 'build-info-debug.json' } else { 'build-info.json' }
$info | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $outDir $infoName) -Encoding UTF8

foreach ($intermediate in @($baseApk, $alignedApk)) {
    if (Test-Path -LiteralPath $intermediate) { Remove-Item -LiteralPath $intermediate -Force }
}

Write-Output ""
Write-Output ("APK ready: " + $outApk)
Write-Output ("Size: " + [math]::Round($apkInfo.Length / 1MB, 2) + " MB")
Write-Output ("SHA-256: " + $hash)
Pop-Location
