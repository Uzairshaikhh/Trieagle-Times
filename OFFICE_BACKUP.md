# Office backup to the WD My Cloud EX2 Ultra

The live website runs on the hosting server (VPS). Every night, a copy of everything is saved on the office NAS. If the server is lost, hacked or deleted, the newspaper can be rebuilt from the office copy.

The copy contains:

- every photo, video, newspaper PDF and private original file (CVs, uploaded originals);
- the database: stories, users, issues, ads, settings, everything else.

**How it works:**

- **Only changes travel.** The first copy takes a while. After that, only new and changed files are copied each night.
- **Nothing is lost by mistake.** If a file is changed or deleted on the server, the office keeps the old version for 30 days in `files-history`. Database copies are kept for 90 days.
- **The office stays closed to the internet.** An office computer connects *out* to the server. No ports are opened on the office router, and the NAS is never reachable from the internet.
- **Read-only access.** The backup login can only read backups. It cannot change or delete anything on the live site, even if the office computer were stolen.
- **Free tools only:** OpenSSH (built into Windows 10/11 and macOS) and [rclone](https://rclone.org).

Files: [infrastructure/office-backup/](infrastructure/office-backup/)

## What the WD My Cloud EX2 Ultra can and cannot do

| Job | On the EX2 Ultra? |
|---|---|
| Store the nightly backup (3 TB) | **Yes.** This is what it is good at. |
| Run the nightly copy by itself | **No.** Its system has no scheduler for scripts, so any always-on office computer runs it (Windows, Mac or Linux). |
| Host the website | **No.** It has a 1.3 GHz ARM processor and 1 GB of memory; the site needs 4–8 GB and normal server software. The VPS hosts the site. |
| Serve photos and videos to readers | **Not recommended.** Readers would load media over the office internet line. Live media stays on the VPS; the NAS holds the copy. |
| Run the free AI models | **No.** They need 8–16 GB of memory. Use the VPS (if it has 16 GB) or an office PC with 16 GB or more. |

**Two disks:** set the NAS to **RAID 1 (mirror)** so one failed disk does not lose the backup. RAID is not a backup by itself. Fire or theft at the office would take both disks, so once a month also copy the NAS `database` folder to a USB drive kept somewhere else.

## One-time setup

### 1. On the NAS (WD dashboard)

1. Create a share called **TrieagleBackup**.
2. Give access only to a NAS user made for this purpose (for example `backupuser`).
3. Switch off public/remote ("cloud") access for this share.

### 2. On the office computer

**Windows:**

1. Make a folder `C:\TrieagleBackup`. Copy `office-pull.ps1` and `office-backup.conf.example` into it, and download `rclone.exe` from rclone.org into the same folder.
2. Create the backup key in PowerShell:
   ```powershell
   ssh-keygen -t ed25519 -N '""' -f C:\TrieagleBackup\trieagle-backup-key
   ```
   This makes two files:
   - `trieagle-backup-key` is the **private** key. It never leaves this computer.
   - `trieagle-backup-key.pub` is the **public** key. It is safe to give to whoever sets up the server.
3. Save the NAS login so scheduled tasks can reach the share (type the password yourself):
   ```powershell
   cmdkey /add:MYCLOUDEX2ULTRA /user:backupuser /pass
   ```

**Mac or Linux:** use `office-pull.sh` instead, with the share mounted (for example `/Volumes/TrieagleBackup`). Install rclone with `brew install rclone` or `sudo apt install rclone`.

### 3. On the hosting server (once)

1. In `infrastructure/production/.env`, check these two lines:
   - `MINIO_BACKUP_USER=office-backup`
   - `BACKUP_EXPORT_DIR=/srv/trieagle-backups/db`
2. Run `./generate-secrets.sh`. It fills in `MINIO_BACKUP_PASSWORD` without changing anything already set.
3. Create the read-only storage login:
   ```sh
   docker compose up -d minio minio-init
   ```
4. Create the read-only server login, giving it the **public** key from the office computer:
   ```sh
   sudo sh ../office-backup/vps-setup-backup-login.sh "ssh-ed25519 AAAA…paste the .pub line…"
   ```
5. Run the nightly database backup at 02:00:
   ```sh
   crontab -e
   0 2 * * * /opt/trieagle/infrastructure/production/backup.sh >> /var/log/trieagle-backup.log 2>&1
   ```

### 4. Fill in office-backup.conf on the office computer

1. Copy `office-backup.conf.example` to `office-backup.conf`.
2. Fill in:
   - `VPS_HOST`: your server's address, or your domain;
   - `SSH_KEY`: the private key path;
   - `NAS_DIR`: for example `\\MYCLOUDEX2ULTRA\TrieagleBackup`;
   - `MINIO_BACKUP_PASSWORD`: copy it from the server's `.env`.

Type the password into the file yourself. Do not send it by chat or email.

### 5. Test, then schedule

```powershell
powershell -ExecutionPolicy Bypass -File C:\TrieagleBackup\office-pull.ps1 -DryRun   # shows what would be copied
powershell -ExecutionPolicy Bypass -File C:\TrieagleBackup\office-pull.ps1           # first real copy (can take hours)
```

Open `\\MYCLOUDEX2ULTRA\TrieagleBackup\LAST_BACKUP.txt`. It should say **Result: OK** and name today's database dump.

Then run it every night at 03:30, after the server's 02:00 dump:

```powershell
schtasks /Create /TN "Trieagle office backup" /SC DAILY /ST 03:30 /RL HIGHEST /TR "powershell -ExecutionPolicy Bypass -File C:\TrieagleBackup\office-pull.ps1"
```

In Task Scheduler, tick **"Run whether user is logged on or not"** and **"Wake the computer to run this task"**. In the computer's power settings, make sure it does not shut down at night.

**Mac or Linux:** add a cron line:

```sh
30 3 * * * /path/to/office-pull.sh >> /tmp/trieagle-backup.log 2>&1
```

## Checking it

- `LAST_BACKUP.txt` on the NAS shows the last run, its result, the newest database copy and the log file.
- A run ends with a **PROBLEM** result if any part failed, or if no database copy from the last 30 hours arrived.
- Detailed logs are in `logs\`, kept 60 days.

## Restoring

**The database** (for example after a bad change). On the server, copy the chosen dump from the NAS into `infrastructure/production/backups/`, then:

```sh
docker compose exec -T postgres pg_restore -U trieagle -d trieagle_times --clean --if-exists < backups/db-YYYYMMDD-HHMM.dump
```

**Everything, onto a new server:**

1. Install as in [DEPLOYMENT.md](DEPLOYMENT.md). Use the same `.env`; keep a copy of it somewhere safe, for example a password manager.
2. Copy the NAS folders `files\trieagle-media`, `files\trieagle-print` and `files\trieagle-private` to the server, for example to `/srv/restore/`, with rclone or WinSCP.
3. Put the files back into storage:
   ```sh
   docker compose run --rm -v /srv/restore:/restore --entrypoint sh minio-init -c \
     'mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" && for b in trieagle-media trieagle-print trieagle-private; do mc mirror --overwrite /restore/$b local/$b; done'
   ```
4. Restore the newest database dump, as above.

**Practise once every three months:** restore onto a test server, so you know it works before you need it.

## How much space

Photos are stored once as the original plus web versions. Videos are the original plus 1080p, 720p and 360p versions. As a rough guide, 3 TB holds:

- several hundred thousand photos, or
- around 1,500 hours of uploaded video at typical phone quality.

`LAST_BACKUP.txt` shows the space used.
