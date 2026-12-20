# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
#
# One-time: creates and provisions the Hyper-V VM that `npm run test:e2e:windows-vm`
# runs the e2e suite in. Runs as a normal user who is in "Hyper-V Administrators"
# (scripts\windows-vm\owner-admin-setup.ps1 does that, once, as administrator):
#
#   powershell -ExecutionPolicy Bypass -File scripts\windows-vm\new-e2e-vm.ps1 -IsoPath C:\path\Win11_Enterprise_Eval.iso
#
# Steps, all unattended (about 30-60 min, most of it Windows Setup):
#   1. A Generation 2 VM sized to this PC (-Cpu, -MemoryGB below), a dynamic 160 GB disk, vTPM and
#      Secure Boot, the "Default Switch" (NAT) network, no automatic checkpoints, and a
#      single 1920x1080 console resolution (Set-VMVideo). The app window asks for
#      1400x900; a 1280-px screen clamps it and three pick tests fail.
#   2. An answer file (autounattend.xml) on a small second ISO, built here with the
#      Windows IMAPI2 COM API: wipe disk 0, install image 1, accept the licence, make a
#      local administrator "erfana" with a random password and log it on automatically.
#   3. Provisioning through PowerShell Direct: permanent auto-logon, no lock screen, no
#      screen saver, display and sleep off, no update restart while signed in, and two
#      scheduled tasks that run in the desktop session (see vm-common.ps1 for why).
#   4. The provisioning task (in the desktop session, elevated): Git for Windows,
#      Python 3.12 and the Visual Studio 2022 C++ build tools (node-pty is rebuilt for
#      Electron on install) through winget. Node itself is installed by each run, from
#      nodejs.org, matching .nvmrc, as the macOS VM run does.
#
# It changes nothing on the host except the VM's own files (under -VmRoot) and
# .local\windows-vm\ (git-ignored). It never turns Hyper-V on and changes no host
# setting. Status: ran end to end on 2026-12-19 (see the doc's Troubleshooting).
[CmdletBinding()]
param(
  [string]$IsoPath,
  [string]$VmName = '',
  [string]$VmRoot = '',
  # 0 = sized to this PC: every logical CPU but 4 (at most 32), and the memory but
  # 16 GB (at most 40 GB). The run keeps the config's 2 Playwright workers (e2e-windows-vm.ps1).
  [int]$Cpu = 0,
  [int]$MemoryGB = 0,
  [int]$DiskGB = 160,
  [int]$ImageIndex = 1,
  # Guest only: exclude C:\erfana from Defender inside the VM. Off by default.
  [switch]$GuestDefenderExclusion
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'vm-common.ps1')
if (-not $VmName) { $VmName = Get-ErfanaVmName }
if (-not $VmRoot) { $VmRoot = Join-Path $script:StateDir 'vm' }
if ($Cpu -le 0) { $Cpu = [Math]::Min(32, [Math]::Max(2, [Environment]::ProcessorCount - 4)) }
if ($MemoryGB -le 0) {
  $hostGB = [Math]::Floor((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
  $MemoryGB = [int][Math]::Min(40, [Math]::Max(8, $hostGB - 16))
}

Assert-HyperVAccess
New-Item -ItemType Directory -Force -Path $script:StateDir, $VmRoot | Out-Null

function New-GuestPassword {
  $sets = @('ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '-_.+')
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $bytes = New-Object byte[] 24
  $rng.GetBytes($bytes)
  $all = -join $sets
  $chars = for ($i = 0; $i -lt 20; $i++) { $all[$bytes[$i] % $all.Length] }
  for ($i = 0; $i -lt 4; $i++) { $chars += $sets[$i][$bytes[20 + $i] % $sets[$i].Length] }
  return (-join $chars)
}

function ConvertTo-XmlText([string]$Text) { return [Security.SecurityElement]::Escape($Text) }

function New-AnswerFile([string]$Path, [string]$Password) {
  $pw = ConvertTo-XmlText $Password
  $intl = '<SetupUILanguage><UILanguage>en-US</UILanguage></SetupUILanguage><InputLocale>en-US</InputLocale><SystemLocale>en-US</SystemLocale><UILanguage>en-US</UILanguage><UserLocale>en-US</UserLocale>'
  # The LabConfig keys only matter if the vTPM could not be added (Enable-VMTPM failed):
  # they let Windows 11 Setup continue without one. With a vTPM they change nothing.
  $bypass = @('BypassTPMCheck', 'BypassSecureBootCheck', 'BypassRAMCheck') | ForEach-Object -Begin { $n = 0 } -Process {
    $n++
    "<RunSynchronousCommand wcm:action=`"add`"><Order>$n</Order><Path>reg add HKLM\SYSTEM\Setup\LabConfig /v $_ /t REG_DWORD /d 1 /f</Path></RunSynchronousCommand>"
  }
  $xml = @"
<?xml version="1.0" encoding="utf-8"?>
<unattend xmlns="urn:schemas-microsoft-com:unattend" xmlns:wcm="http://schemas.microsoft.com/WMIConfig/2002/State">
  <settings pass="windowsPE">
    <component name="Microsoft-Windows-International-Core-WinPE" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS">$intl</component>
    <component name="Microsoft-Windows-Setup" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS">
      <RunSynchronous>$($bypass -join '')</RunSynchronous>
      <DiskConfiguration>
        <Disk wcm:action="add">
          <DiskID>0</DiskID><WillWipeDisk>true</WillWipeDisk>
          <CreatePartitions>
            <CreatePartition wcm:action="add"><Order>1</Order><Type>EFI</Type><Size>260</Size></CreatePartition>
            <CreatePartition wcm:action="add"><Order>2</Order><Type>MSR</Type><Size>16</Size></CreatePartition>
            <CreatePartition wcm:action="add"><Order>3</Order><Type>Primary</Type><Extend>true</Extend></CreatePartition>
          </CreatePartitions>
          <ModifyPartitions>
            <ModifyPartition wcm:action="add"><Order>1</Order><PartitionID>1</PartitionID><Format>FAT32</Format><Label>System</Label></ModifyPartition>
            <ModifyPartition wcm:action="add"><Order>2</Order><PartitionID>3</PartitionID><Format>NTFS</Format><Label>Windows</Label><Letter>C</Letter></ModifyPartition>
          </ModifyPartitions>
        </Disk>
      </DiskConfiguration>
      <ImageInstall><OSImage>
        <InstallFrom><MetaData wcm:action="add"><Key>/IMAGE/INDEX</Key><Value>$ImageIndex</Value></MetaData></InstallFrom>
        <InstallTo><DiskID>0</DiskID><PartitionID>3</PartitionID></InstallTo>
      </OSImage></ImageInstall>
      <UserData><AcceptEula>true</AcceptEula></UserData>
    </component>
  </settings>
  <settings pass="specialize">
    <component name="Microsoft-Windows-Shell-Setup" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS">
      <ComputerName>ERFANA-E2E</ComputerName><TimeZone>UTC</TimeZone>
    </component>
  </settings>
  <settings pass="oobeSystem">
    <component name="Microsoft-Windows-International-Core" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS">
      <InputLocale>en-US</InputLocale><SystemLocale>en-US</SystemLocale><UILanguage>en-US</UILanguage><UserLocale>en-US</UserLocale>
    </component>
    <component name="Microsoft-Windows-Shell-Setup" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS">
      <OOBE>
        <HideEULAPage>true</HideEULAPage><HideOEMRegistrationScreen>true</HideOEMRegistrationScreen>
        <HideOnlineAccountScreens>true</HideOnlineAccountScreens><HideWirelessSetupInOOBE>true</HideWirelessSetupInOOBE>
        <ProtectYourPC>3</ProtectYourPC>
      </OOBE>
      <UserAccounts><LocalAccounts><LocalAccount wcm:action="add">
        <Name>$($script:GuestUser)</Name><Group>Administrators</Group><DisplayName>Erfana e2e</DisplayName>
        <Password><Value>$pw</Value><PlainText>true</PlainText></Password>
      </LocalAccount></LocalAccounts></UserAccounts>
      <AutoLogon>
        <Enabled>true</Enabled><Username>$($script:GuestUser)</Username><LogonCount>9999999</LogonCount>
        <Password><Value>$pw</Value><PlainText>true</PlainText></Password>
      </AutoLogon>
    </component>
  </settings>
</unattend>
"@
  [IO.File]::WriteAllText($Path, $xml, (New-Object Text.UTF8Encoding($false)))
}

function New-IsoFromFolder([string]$Folder, [string]$IsoFile) {
  if (-not ('ErfanaIsoWriter' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
public static class ErfanaIsoWriter {
  public static void Write(string path, object comStream, int blockSize, int totalBlocks) {
    IStream source = (IStream)comStream;
    IntPtr read = Marshal.AllocHGlobal(4);
    try {
      using (FileStream target = File.Open(path, FileMode.Create)) {
        byte[] buffer = new byte[blockSize];
        for (int i = 0; i < totalBlocks; i++) {
          source.Read(buffer, blockSize, read);
          target.Write(buffer, 0, Marshal.ReadInt32(read));
        }
      }
    } finally { Marshal.FreeHGlobal(read); }
  }
}
'@
  }
  $image = New-Object -ComObject IMAPI2FS.MsftFileSystemImage
  $image.FileSystemsToCreate = 3 # ISO 9660 + Joliet
  $image.VolumeName = 'UNATTEND'
  $image.Root.AddTree($Folder, $false)
  $result = $image.CreateResultImage()
  [ErfanaIsoWriter]::Write($IsoFile, $result.ImageStream, $result.BlockSize, $result.TotalBlocks)
}

# Windows Setup on a Generation 2 VM stops at "Press any key to boot from CD or DVD".
# Nobody is at the console, so press Enter through the VM's synthetic keyboard (WMI).
# First run (2026-12-19): one keyboard object read once and a press every second for
# 25 s missed the prompt, and the VM stopped at "The boot loader failed". Pressing every
# 250 ms with the keyboard read again each time got through. Keep the window short:
# a later Enter could land on Setup's own Cancel button.
function Send-BootKeys([string]$Name, [int]$Seconds = 15) {
  $cs = Get-CimInstance -Namespace root\virtualization\v2 -ClassName Msvm_ComputerSystem -Filter "ElementName='$Name'"
  $until = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $until) {
    try {
      $keyboard = Get-CimAssociatedInstance -InputObject $cs -ResultClassName Msvm_Keyboard
      Invoke-CimMethod -InputObject $keyboard -MethodName TypeKey -Arguments @{ keyCode = [uint32]13 } | Out-Null
    } catch {}
    Start-Sleep -Milliseconds 250
  }
}

$existing = Get-VM -Name $VmName -ErrorAction SilentlyContinue
if ($existing) {
  Write-Host "The VM '$VmName' exists. Skipping creation and Windows Setup; provisioning runs again."
} else {
  if (-not $IsoPath -or -not (Test-Path $IsoPath)) { throw 'Give -IsoPath: the Windows 11 Enterprise evaluation ISO (docs/testing/e2e-windows-vm.md, step 2).' }
  $password = New-GuestPassword
  $credential = New-Object Management.Automation.PSCredential($script:GuestUser, (ConvertTo-SecureString $password -AsPlainText -Force))
  $credential | Export-Clixml (Get-GuestCredentialPath)

  $answerDir = Join-Path $VmRoot 'unattend'
  $answerIso = Join-Path $VmRoot 'unattend.iso'
  New-Item -ItemType Directory -Force -Path $answerDir | Out-Null
  New-AnswerFile (Join-Path $answerDir 'autounattend.xml') $password
  New-IsoFromFolder $answerDir $answerIso
  Remove-Item -Recurse -Force $answerDir

  $vhd = Join-Path $VmRoot "$VmName.vhdx"
  Write-Host "Creating the VM '$VmName' in $VmRoot."
  New-VM -Name $VmName -Generation 2 -MemoryStartupBytes ([int64]$MemoryGB * 1GB) -NewVHDPath $vhd -NewVHDSizeBytes ([int64]$DiskGB * 1GB) -Path $VmRoot -SwitchName 'Default Switch' | Out-Null
  Set-VM -Name $VmName -ProcessorCount $Cpu -StaticMemory -AutomaticCheckpointsEnabled $false -AutomaticStopAction ShutDown -CheckpointType Production
  Set-VMVideo -VMName $VmName -ResolutionType Single -HorizontalResolution 1920 -VerticalResolution 1080
  try {
    Set-VMKeyProtector -VMName $VmName -NewLocalKeyProtector
    Enable-VMTPM -VMName $VmName
  } catch {
    Write-Warning "No vTPM ($($_.Exception.Message.Split([Environment]::NewLine)[0])). Setup continues through the LabConfig bypass in the answer file."
  }
  Add-VMDvdDrive -VMName $VmName -Path $IsoPath
  Add-VMDvdDrive -VMName $VmName -Path $answerIso
  $dvd = Get-VMDvdDrive -VMName $VmName | Where-Object Path -eq $IsoPath
  Set-VMFirmware -VMName $VmName -FirstBootDevice $dvd

  Write-Host 'Starting Windows Setup (unattended; 20-40 min).'
  Start-VM -Name $VmName
  Send-BootKeys $VmName
  # Setup reboots several times; the DVD prompt then times out by itself and the disk boots.
  Wait-GuestDesktop $VmName $credential 5400

  Get-VMDvdDrive -VMName $VmName | Remove-VMDvdDrive
  Set-VMFirmware -VMName $VmName -FirstBootDevice (Get-VMHardDiskDrive -VMName $VmName)
  Remove-Item -Force $answerIso # it holds the guest password in plain text
  $password = $null
}

$credential = Get-GuestCredential
if ((Get-VM -Name $VmName).State -ne 'Running') { Start-VM -Name $VmName }
Wait-GuestDesktop $VmName $credential

Write-Host 'Provisioning the guest settings and tasks.'
$plain = $credential.GetNetworkCredential().Password
Invoke-Guest $VmName $credential {
  param($user, $password, $runDir, $guestRepo, $defenderExclusion)
  $ErrorActionPreference = 'Stop'
  $winlogon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
  Set-ItemProperty $winlogon AutoAdminLogon '1'
  Set-ItemProperty $winlogon DefaultUserName $user
  Set-ItemProperty $winlogon DefaultPassword $password
  Remove-ItemProperty $winlogon AutoLogonCount -ErrorAction SilentlyContinue
  $personalization = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization'
  New-Item -Force $personalization | Out-Null
  Set-ItemProperty $personalization NoLockScreen 1 -Type DWord
  $desktop = 'HKCU:\Control Panel\Desktop'
  Set-ItemProperty $desktop ScreenSaveActive '0'
  Set-ItemProperty $desktop ScreenSaverIsSecure '0'
  $au = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU'
  New-Item -Force $au | Out-Null
  Set-ItemProperty $au NoAutoRebootWithLoggedOnUsers 1 -Type DWord
  & powercfg.exe /change monitor-timeout-ac 0
  & powercfg.exe /change standby-timeout-ac 0
  & powercfg.exe /change hibernate-timeout-ac 0
  & powercfg.exe /setacvalueindex SCHEME_CURRENT SUB_NONE CONSOLELOCK 0
  # Developer Mode, as on a developer's PC (docs/build/windows.md): it lets the
  # non-elevated run user create symlinks, which the html-preview-frames,
  # html-preview-open-in-browser and profile-safety specs seed (EPERM without it).
  $appModel = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock'
  New-Item -Force $appModel | Out-Null
  Set-ItemProperty $appModel AllowDevelopmentWithoutDevLicense 1 -Type DWord
  if ($defenderExclusion) { Add-MpPreference -ExclusionPath $guestRepo }
  New-Item -ItemType Directory -Force -Path $runDir, $guestRepo | Out-Null

  $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 8) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
  $hidden = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File'
  # Provision: elevated (installers). Run: the user's normal, filtered token, as a user runs Erfana.
  $tasks = @(
    @{ Name = 'ErfanaE2E-Provision'; File = "$runDir\guest-provision.ps1"; Level = 'Highest' },
    @{ Name = 'ErfanaE2E-Run'; File = "$guestRepo\scripts\windows-vm\guest-run.ps1"; Level = 'Limited' }
  )
  foreach ($t in $tasks) {
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "$hidden `"$($t.File)`""
    $principal = New-ScheduledTaskPrincipal -UserId "$env:COMPUTERNAME\$user" -LogonType Interactive -RunLevel $t.Level
    Register-ScheduledTask -TaskName $t.Name -Action $action -Principal $principal -Settings $settings -Force | Out-Null
  }
} @($script:GuestUser, $plain, $script:GuestRunDir, $script:GuestRepo, [bool]$GuestDefenderExclusion)
$plain = $null

Write-Host 'Restarting the guest so auto-logon and the lock-screen policy apply.'
# A clean shutdown, never Restart-VM: its default is a hard reset, and on the first run
# (2026-12-19) the reset lost the scheduled tasks registered a moment before (their XML
# files stayed, the Task Scheduler's registry entries were gone).
Stop-VM -Name $VmName
Start-VM -Name $VmName
Wait-VM -Name $VmName -For Heartbeat -Timeout 600
Wait-GuestDesktop $VmName $credential

Write-Host 'Installing Git for Windows, Python 3.12 and the VS 2022 C++ build tools in the guest (10-30 min).'
$session = New-PSSession -VMName $VmName -Credential $credential
try {
  Copy-Item -ToSession $session -Path (Join-Path $PSScriptRoot 'guest-provision.ps1') -Destination "$($script:GuestRunDir)\guest-provision.ps1" -Force
  $code = Invoke-GuestTask $session 'ErfanaE2E-Provision' 'Provision' 7200
} finally { Remove-PSSession $session }
if ($code -ne 0) { throw "Guest provisioning failed (exit $code). Its log: $($script:GuestRunDir)\Provision.log in the VM." }

Stop-VM -Name $VmName
Write-Host "Done. The VM '$VmName' is ready and stopped. Run: npm run test:e2e:windows-vm"
