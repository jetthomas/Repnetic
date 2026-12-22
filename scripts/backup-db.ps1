# Backs up the live Repnetic database on the Windows PC that runs it (README: "Automatic backups").
# Task Scheduler runs it every night. Each run makes a backup in $Dir, restores it into a scratch
# database to prove that it works, then copies it to $CopyTo, on another drive or computer.
# A failure stays on the screen until it's closed; everything is in $Dir\backup.log.
# Plain ASCII only: Windows PowerShell 5.1 misreads anything else.
param(
  [Parameter(Mandatory)] [string] $CopyTo,      # a folder NOT on this PC's own disk
  [string] $Dir = "$HOME\RepneticBackups",
  [string] $Password = "$HOME\repnetic-sa.xml", # made with: Get-Credential sa | Export-Clixml
  [string] $Container = 'gymdb',
  [int] $Keep = 30                              # the newest this many stay, in each folder
)
$ErrorActionPreference = 'Stop'
$scratch = 'Gym_App_BackupCheck'
$inside = '/var/opt/mssql/data'

function Log($text) {
  "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text" | Tee-Object -Append (Join-Path $Dir backup.log)
}

function Docker-Run {
  docker @args
  if ($LASTEXITCODE) { throw "docker $($args[0]) failed. Is Docker running, with $Container in it?" }
}

# Runs SQL as sa and gives back what it printed. -e passes the password by name, so it's on no command line
function Sql($query) {
  $ErrorActionPreference = 'Continue' # or 5.1 stops at the first line of an error, before it's in $out
  $out = docker exec -e SQLCMDPASSWORD $Container /opt/mssql-tools18/bin/sqlcmd -C -b -h -1 -S localhost -U sa -Q "SET NOCOUNT ON; $query" 2>&1
  if ($LASTEXITCODE) { throw "SQL Server in $Container didn't answer, or said no: $out" }
  "$out".Trim()
}

# The backups hold members' emails, password hashes and health data: only you (and Windows) may read them
if (-not (Test-Path $Dir)) {
  New-Item -ItemType Directory $Dir | Out-Null
  icacls $Dir /inheritance:r /grant "${env:USERNAME}:(OI)(CI)F" /grant 'SYSTEM:(OI)(CI)F' | Out-Null
}

$file = "Gym_App_$(Get-Date -Format 'yyyy-MM-dd_HHmmss').bak"
$made = Join-Path $Dir $file
$copy = Join-Path $CopyTo $file
try {
  $env:SQLCMDPASSWORD = (Import-Clixml $Password).GetNetworkCredential().Password

  # COPY_ONLY: a one-off copy that changes nothing in the live database
  Sql "BACKUP DATABASE Gym_App TO DISK = N'$inside/$file' WITH INIT, COPY_ONLY, CHECKSUM" | Out-Null
  Docker-Run cp "${Container}:$inside/$file" $made

  # Only a restore proves a backup. Files of its own (MOVE), so it can't touch Gym_App's
  Sql "DROP DATABASE IF EXISTS $scratch;
    RESTORE DATABASE $scratch FROM DISK = N'$inside/$file' WITH CHECKSUM,
    MOVE N'Gym_App' TO N'$inside/$scratch.mdf', MOVE N'Gym_App_log' TO N'$inside/$scratch.ldf';
    DBCC CHECKDB ($scratch) WITH NO_INFOMSGS" | Out-Null
  $members = Sql "SELECT COUNT(*) FROM $scratch.dbo.Users"
  if ([int] $members -lt 1) { throw "$file has no members in it." }
  Log "made $file, and restored it: $members members"

  # .part first, so half a copy never looks like a backup
  if (-not (Test-Path $CopyTo)) { throw "Can't find $CopyTo to copy $file to. Is the drive plugged in?" }
  Copy-Item $made "$copy.part"
  if ((Get-FileHash $made).Hash -ne (Get-FileHash "$copy.part").Hash) {
    throw "The copy of $file in $CopyTo is damaged."
  }
  Rename-Item "$copy.part" $file
  Log "copied it to $CopyTo"

  # Old ones go only after a good night, so a run of failures never deletes the last good backup
  foreach ($folder in $Dir, $CopyTo) {
    Get-ChildItem $folder -Filter 'Gym_App_*.bak' | Sort-Object Name -Descending |
      Select-Object -Skip $Keep | Remove-Item
  }
} catch {
  $problem = "$_"
  Log "FAILED: $problem"
} finally {
  # Best effort: the scratch database and the file inside the container
  try {
    Sql "DROP DATABASE IF EXISTS $scratch" | Out-Null
    Docker-Run exec -u root $Container rm -f "$inside/$file"
  } catch { Log "couldn't tidy up: $_" }
  $env:SQLCMDPASSWORD = $null
}
if ($problem) {
  (New-Object -ComObject WScript.Shell).Popup($problem, 0, 'Repnetic backup failed', 48) | Out-Null
  exit 1
}
