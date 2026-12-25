# Run with Windows PowerShell so the .NET Framework speech voices are available.
param([Parameter(Mandatory=$true)][string]$Destination)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voice.SetOutputToWaveFile($Destination)
  $voice.Speak("Welcome to the team meeting. Today we are reviewing the project schedule. The final confirmation number is seven four nine.")
} finally {
  $voice.Dispose()
}
