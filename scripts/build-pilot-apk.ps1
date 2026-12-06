# Build the MarHub Pilot APK on Windows and copy it to artifacts/MarHub-Pilot-<version>.apk.
#
# Needs:
#  - The local toolchain folder (default .expo/android-lan): sdk/, node/, gradle/,
#    pilot-public-firebase.json and pilot-public-oauth.txt.
#  - The dedicated Pilot signing key (default %USERPROFILE%\.marhub-signing\pilot-signing.properties).
#    Its SHA-1 must be registered for vn.marchix.quanly.pilot in Firebase, or Google Sign-In fails (code 10).
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\build-pilot-apk.ps1
param(
  [string]$ToolchainDir = (Join-Path $PSScriptRoot '..\.expo\android-lan'),
  [string]$SigningProperties = (Join-Path $env:USERPROFILE '.marhub-signing\pilot-signing.properties'),
  # By default Gradle runs offline from the local cache. Pass -Online when the cache lacks a plugin or dependency.
  [switch]$Online,
  # Reuse the existing android/ folder (and its compiled native code) after an interrupted build.
  [switch]$SkipPrebuild
)
# Native tools write warnings to stderr; Windows PowerShell 5.1 would treat them as fatal under 'Stop'.
$ErrorActionPreference = 'Continue'

function Assert-Step([string]$Name) {
  if ($LASTEXITCODE -ne 0) { throw "$Name failed (exit $LASTEXITCODE)" }
}

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$ToolchainDir = (Resolve-Path $ToolchainDir).Path
if (-not (Test-Path $SigningProperties)) { throw "Missing Pilot signing properties: $SigningProperties" }

$firebase = Get-Content (Join-Path $ToolchainDir 'pilot-public-firebase.json') -Raw | ConvertFrom-Json
if ($firebase.projectId -ne 'quanly-marchix' -or -not $firebase.apiKey -or -not $firebase.appId) {
  throw 'Missing Marchix Pilot Firebase config'
}
$env:EXPO_PUBLIC_FIREBASE_MODE = 'pilot'
$env:EXPO_PUBLIC_FIREBASE_PROJECT_ID = $firebase.projectId
$env:EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN = $firebase.authDomain
$env:EXPO_PUBLIC_FIREBASE_API_KEY = $firebase.apiKey
$env:EXPO_PUBLIC_FIREBASE_APP_ID = $firebase.appId
$env:EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = (Get-Content (Join-Path $ToolchainDir 'pilot-public-oauth.txt') -Raw).Trim()
$env:EXPO_PUBLIC_ENABLE_TASK_ASSIGNMENT = 'true'
Remove-Item Env:MARCHIX_LAN_APK -ErrorAction SilentlyContinue
$env:MARCHIX_ANDROID_SIGNING_PROPERTIES = (Resolve-Path $SigningProperties).Path
$env:GRADLE_USER_HOME = Join-Path $ToolchainDir 'gradle'
$env:ANDROID_HOME = Join-Path $ToolchainDir 'sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:Path = "$(Join-Path $ToolchainDir 'node');$env:JAVA_HOME\bin;$env:Path"
$env:TEMP = Join-Path $ToolchainDir 'temp'
$env:TMP = $env:TEMP
$env:CI = '1'
$env:NODE_OPTIONS = '--max-old-space-size=700'

Set-Location $repo
if (-not $SkipPrebuild) {
  npx.cmd expo prebuild --platform android --no-install
  Assert-Step 'expo prebuild'
}

# Long native object paths are kept under MAX_PATH by CMAKE_OBJECT_PATH_MAX (app.config.js).
try {
  if (-not $Online) { $env:EXPO_OFFLINE = '1' }
  $env:JAVA_TOOL_OPTIONS = '-XX:ActiveProcessorCount=2 -XX:+UseSerialGC -Xss512k'
  Set-Location "$repo\android"
  $flags = @('--console=plain', '--max-workers=1', '--no-parallel', '--no-daemon',
    '-Pkotlin.compiler.execution.strategy=in-process', '-Dorg.gradle.jvmargs=-Xmx768m -XX:MaxMetaspaceSize=512m',
    '-Pandroid.enableMinifyInReleaseBuilds=false', '-PreactNativeArchitectures=arm64-v8a')
  if (-not $Online) { $flags = @('--offline') + $flags }
  # A resumed build keeps the native code compiled earlier; re-running ninja would re-stat very long
  # Gradle cache paths and fail on Windows.
  if (-not $SkipPrebuild) {
    & ./gradlew.bat @flags ':app:configureCMakeRelWithDebInfo[arm64-v8a]'
    Assert-Step 'CMake configure'
    $ninja = Get-ChildItem 'app/.cxx/RelWithDebInfo/*/arm64-v8a/build.ninja' |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $ninja) { throw 'Gradle did not generate a Ninja build' }
    & "$env:ANDROID_HOME/cmake/3.22.1/bin/ninja.exe" -C $ninja.DirectoryName -j 1 appmodules react_codegen_safeareacontext
    Assert-Step 'ninja'
  }
  & ./gradlew.bat @flags ':app:assembleRelease' -x ':app:buildCMakeRelWithDebInfo[arm64-v8a]'
  Assert-Step 'assembleRelease'
} finally {
  Set-Location $repo
}

$version = (Select-String -Path 'android/app/build.gradle' -Pattern 'versionName "([^"]+)"').Matches[0].Groups[1].Value
New-Item -ItemType Directory -Force 'artifacts' | Out-Null
$apk = "artifacts/MarHub-Pilot-$version.apk"
Copy-Item 'android/app/build/outputs/apk/release/app-release.apk' $apk -Force
$buildTools = (Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') | Sort-Object Name | Select-Object -Last 1).FullName
& "$buildTools\apksigner.bat" verify --print-certs $apk | Select-String 'SHA-1'
Write-Host "Built $apk"
