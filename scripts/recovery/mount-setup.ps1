param([switch]$Transfer)
$ErrorActionPreference='Stop'
$root='D:\printingbg-recovery'
$vmName='printingbg-recovery'
$image=if($Transfer){'printingbg-recovery-transfer.iso'}else{'printingbg-recovery-setup.iso'}
$iso=Join-Path $root $image
$evidence=Join-Path $root $(if($Transfer){'vm-transfer-host.json'}else{'vm-setup-host.json'})
try {
 $vm=Get-VM -Name $vmName -ErrorAction Stop
 if($vm.State -ne 'Running'){throw 'Expected running recovery VM'}
 $disks=@(Get-VMHardDiskDrive -VMName $vmName)
 $paths=@($vm.Path,$vm.ConfigurationLocation,$vm.CheckpointFileLocation,$vm.SmartPagingFilePath)+@($disks | ForEach-Object Path)
 if($disks.Count -ne 1 -or @($paths | Where-Object { $_ -notlike 'D:\printingbg-recovery\vm*' }).Count){throw 'VM configuration or disk is outside the recovery directory on D:'}
 $vhd=Get-VHD -Path $disks[0].Path
 if($vhd.ParentPath -or $vhd.Size -ne 40GB -or $vm.MemoryStartup -ne 8GB){throw 'Unexpected disk chain, disk capacity, or RAM'}
 if(@(Get-VMNetworkAdapter -VMName $vmName | Where-Object SwitchName).Count){throw 'Connected network adapter'}
 $sharing=@(Get-VMIntegrationService -VMName $vmName | Where-Object {$_.Id -match '6C09BB55-D683-4DA0-8931-C9BF705F6480' -or $_.Name -eq 'Guest Service Interface'})
 if($sharing.Count -ne 1 -or $sharing[0].Enabled){throw 'Guest file copy must be disabled'}
 if(@(Get-VMSnapshot -VMName $vmName).Count -or $vm.AutomaticCheckpointsEnabled){throw 'Existing or enabled checkpoints require review'}
 $hash=(Get-Content -Raw -LiteralPath ($iso+'.sha256')).Trim()
 if($hash -notmatch '^[0-9a-f]{64}$' -or (Get-FileHash -LiteralPath $iso).Hash -ne $hash){throw 'ISO hash mismatch'}
 $dvd=@(Get-VMDvdDrive -VMName $vmName)
 if($dvd.Count -gt 1){throw 'Unexpected DVD drive count'}
 if($dvd.Count -eq 1){Set-VMDvdDrive -VMDvdDrive $dvd[0] -Path $iso}
 else{Add-VMDvdDrive -VMName $vmName -Path $iso}
 if((Get-VMDvdDrive -VMName $vmName).Path -ne $iso){throw 'ISO mount failed'}
 [ordered]@{result='PASS';vm=$vm.Name;state=[string]$vm.State;disk=$disks[0].Path;configuration=$vm.ConfigurationLocation;
  checkpointLocation=$vm.CheckpointFileLocation;pagingLocation=$vm.SmartPagingFilePath;size=$vhd.Size;memory=$vm.MemoryStartup;
  connectedAdapters=0;guestFileCopy=$false;mounted=$iso} | ConvertTo-Json | Set-Content -LiteralPath $evidence -Encoding utf8
 Write-Host 'PASS. In the logged-in VM console type:'
 if($Transfer){Write-Host 'sudo umount /mnt && sudo mount -o ro /dev/sr0 /mnt && bash /mnt/restore.sh'}
 else{Write-Host 'sudo mount -o ro /dev/sr0 /mnt && bash /mnt/setup.sh'}
} catch {
 [ordered]@{result='BLOCKED';reason=$_.Exception.Message} | ConvertTo-Json | Set-Content -LiteralPath $evidence -Encoding utf8
 throw
}
