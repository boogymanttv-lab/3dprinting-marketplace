param([Parameter(Mandatory)][string]$Contents,[Parameter(Mandatory)][string]$Iso)
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath $Iso){throw 'ISO already exists'}
if(-not (Test-Path -LiteralPath $Contents -PathType Container)){throw 'Missing ISO source'}
Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
public static class PrintingBgIso {
 public static void Write(object imageStream, string path) {
  IStream stream=(IStream)imageStream;
  byte[] buffer=new byte[1048576];
  IntPtr count=Marshal.AllocHGlobal(sizeof(int));
  try {
   using(var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write)) {
    while(true) {
     Marshal.WriteInt32(count,0);
     stream.Read(buffer,buffer.Length,count);
     int n=Marshal.ReadInt32(count);
     if(n==0) break;
     output.Write(buffer,0,n);
    }
   }
  } finally { Marshal.FreeHGlobal(count); }
 }
}
"@
$image=New-Object -ComObject IMAPI2FS.MsftFileSystemImage
$image.FileSystemsToCreate=3
$image.FreeMediaBlocks=2000000
$image.VolumeName='PRINTINGBG_RECOVERY'
$image.Root.AddTree($Contents,$false)
[PrintingBgIso]::Write($image.CreateResultImage().ImageStream,$Iso)
(Get-FileHash -LiteralPath $Iso).Hash.ToLowerInvariant() | Set-Content -LiteralPath ($Iso+'.sha256') -Encoding ascii
