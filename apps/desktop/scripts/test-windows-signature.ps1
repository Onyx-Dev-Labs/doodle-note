# Exercise the verification policy with synthetic metadata and a stand-in for
# the Windows SDK. No Azure credentials, certificates, or signing operations.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-signature-policy.ps1"
$root = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()))
try {
  $tool = Join-Path $root.FullName 'test tool.ps1'
  $files = @('setup.exe', 'DoodleNote.exe') | ForEach-Object {
    (New-Item -ItemType File -Path (Join-Path $root.FullName $_)).FullName
  }
  @'
if ($args.Count -ne 6 -or ($args[0..4] -join ' ') -cne 'verify /pa /all /v /tw') {
  throw 'Expected SignTool to check every signature and warn on missing timestamps'
}
if ($args[5] -eq $fileUnderTest) { exit $toolExit }
exit 0
'@ | Set-Content -LiteralPath $tool

  function Get-AuthenticodeSignature($LiteralPath) {
    $affected = $LiteralPath -eq $fileUnderTest
    $cert = [pscustomobject]@{
      Subject = 'CN=Onyx Dev Labs LLC'
      Thumbprint = [IO.Path]::GetFileName($LiteralPath)
      EnhancedKeyUsageList = @(
        [pscustomobject]@{ ObjectId = '1.3.6.1.4.1.311.97.1.0' }
        [pscustomobject]@{ ObjectId = '1.3.6.1.4.1.311.97.11113141.865371015.252532250.999135696' }
      )
    }
    $cert | Add-Member ScriptMethod GetNameInfo { $this.Subject.Substring(3) }
    $sig = [pscustomobject]@{ Status = 'Valid'; SignerCertificate = $cert; TimeStamperCertificate = 'timestamp' }
    if ($affected) {
      switch ($fault) {
        'publisher' { $cert.Subject = 'CN=Other Company' }
        'profile' { $cert.EnhancedKeyUsageList = @($cert.EnhancedKeyUsageList[0]) }
        'timestamp' { $sig.TimeStamperCertificate = $null }
        'trust' { $sig.Status = 'NotTrusted' }
      }
    }
    $sig
  }

  foreach ($fileUnderTest in $files) {
    foreach ($fault in 'valid','warning','error','publisher','profile','timestamp','trust') {
      $toolExit = switch ($fault) { 'warning' { 2 } 'error' { 1 } default { 0 } }
      $expected = switch ($fault) { 'warning' { 'SignTool' } 'error' { 'SignTool' } 'trust' { 'NotTrusted' } default { $fault } }
      try {
        Assert-DoodleNoteSignatures -Files $files -SignTool $tool -ArtifactSigning
      } catch {
        if ($fault -eq 'valid' -or $_.Exception.Message -notmatch $expected) { throw }
        continue
      }
      if ($fault -ne 'valid') { throw "Accepted $fault for $fileUnderTest" }
    }
  }
  Write-Host 'Windows signature policy tests passed'
} finally {
  Remove-Item -LiteralPath $root.FullName -Recurse -Force
}
