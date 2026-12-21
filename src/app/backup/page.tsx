import { getBackupDir, listBackups } from "@/lib/backup";
import { BackupView } from "@/components/backup/backup-view";

export const dynamic = "force-dynamic";

export default async function BackupPage() {
  let backups: Awaited<ReturnType<typeof listBackups>> = [];
  let folder = "";
  let error: string | null = null;
  try {
    folder = getBackupDir();
    backups = await listBackups();
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not read the backup folder.";
  }
  return <BackupView backups={backups} folder={folder} error={error} />;
}
