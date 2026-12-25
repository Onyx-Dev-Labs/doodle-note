function Assert-DoodleNoteSignatures {
  param(
    [Parameter(Mandatory)][string[]]$Files,
    [Parameter(Mandatory)][string]$SignTool,
    [switch]$ArtifactSigning
  )
  # The profile EKU is stable across Microsoft's daily certificate renewals.
  $profileEku = '1.3.6.1.4.1.311.97.11113141.865371015.252532250.999135696'
  $signer = $null

  foreach ($file in $Files) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
      throw "Missing Windows release artifact $file"
    }
    # Exit 2 is a warning (including an absent timestamp). Fail closed.
    & $SignTool verify /pa /all /v /tw $file
    if ($LASTEXITCODE -ne 0) {
      throw "SignTool verification failed for $file (exit $LASTEXITCODE)"
    }
    $signature = Get-AuthenticodeSignature -LiteralPath $file
    if ($signature.Status -ne "Valid" -or -not $signature.SignerCertificate) {
      throw "Refusing to publish $file with Authenticode status $($signature.Status)"
    }
    $cert = $signature.SignerCertificate
    if ($cert.GetNameInfo('SimpleName', $false) -cne 'Onyx Dev Labs LLC') {
      throw "Unexpected Windows publisher on $file"
    }
    if (-not $signature.TimeStamperCertificate) { throw "Missing signing timestamp on $file" }
    $usages = @($cert.EnhancedKeyUsageList | ForEach-Object { $_.ObjectId })
    # Some PowerShell hosts expose only the X509 extension on the signer.
    $usages += @($cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.37' } |
      ForEach-Object { $_.EnhancedKeyUsages } | ForEach-Object { $_.Value })
    $identity = $cert.Thumbprint
    if ($ArtifactSigning -or $usages -contains '1.3.6.1.4.1.311.97.1.0') {
      if ($usages -notcontains $profileEku) { throw "Unexpected Azure signing profile on $file" }
      $identity = $profileEku
    }
    if ($signer -and $signer -ne $identity) {
      throw "The Windows application and installer have different signing identities."
    }
    $signer = $identity
    Write-Host "Valid Authenticode signature on $file from $($signature.SignerCertificate.Subject)"
  }
}
