# Backups and restore

Weekly (Monday 03:00 IST) `backup.yml` takes an encrypted `pg_dump` of the Neon database and keeps
it for 30 days as a GitHub Actions artifact ("db-backup"). Neon's own 24-hour history (point-in-time
restore on the free plan) covers mistakes made today.

## One-time setup (owner)
1. Neon console -> Connection details -> copy the **direct** (non-pooled) connection string.
2. GitHub -> repo -> Settings -> Secrets and variables -> Actions -> New repository secret:
   - `BACKUP_DATABASE_URL` = that connection string
   - `BACKUP_PASSPHRASE` = a long random passphrase (keep a copy in your password manager;
     without it the backups cannot be opened)
3. Actions -> Backup -> Run workflow, and check the run made an artifact.

## Restore (into a new Neon branch first, never straight over production)
1. Download the artifact zip from the run, unzip it.
2. `gpg --decrypt trade-lab-YYYYMMDD.dump.gpg > trade-lab.dump` (asks for the passphrase)
3. Neon console -> Branches -> create a branch -> copy its connection string.
4. `pg_restore --no-owner --no-privileges --clean --if-exists -d "<branch connection string>" trade-lab.dump`
5. Check the app against the branch (local `.env`), then point production at it or copy rows back.
