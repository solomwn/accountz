"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { DatabaseBackup, Download, History, RotateCcw, Upload } from "lucide-react";
import type { StoredBackup } from "@/lib/backup";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TableEmptyState } from "@/components/ui/table-empty-state";
import {
  dataCardContentClass,
  dataCardHeaderClass,
  dataCardTitleClass,
  dataTableHeaderRowClass,
} from "@/lib/premium-data-card";

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatWhen(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const CONFIRM_TEXT =
  "Restore this backup?\n\nAll current data (accounts, transactions, categories, budgets, bills, income sources) will be REPLACED by the backup.\n\nA safety copy of your current data is saved first, so you can undo this from the list below.";

export function BackupView({
  backups,
  folder,
  error,
}: {
  backups: StoredBackup[];
  folder: string;
  error: string | null;
}) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<"backup" | "restore" | null>(null);

  async function handleBackup() {
    setBusy("backup");
    try {
      const response = await fetch("/api/backup", { cache: "no-store" });
      if (!response.ok) throw new Error(await response.text());
      const name =
        response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ??
        "accountz-backup.sql";
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Backup downloaded.");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Backup failed.");
    } finally {
      setBusy(null);
    }
  }

  async function restore(body: FormData) {
    if (!window.confirm(CONFIRM_TEXT)) return;
    setBusy("restore");
    try {
      const response = await fetch("/api/backup/restore", { method: "POST", body });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      toast.success(
        `Backup restored: ${result.transactions.toLocaleString()} transactions.`
      );
      if (result.warnings?.length) {
        console.warn("Restore warnings:", result.warnings);
        toast.warning(`${result.warnings.length} warning(s) while loading; see the browser console.`);
      }
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Restore failed.", {
        duration: 15000,
      });
    } finally {
      setBusy(null);
    }
  }

  function restoreFromFile() {
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    void restore(body);
  }

  function restoreStored(name: string) {
    const body = new FormData();
    body.append("name", name);
    void restore(body);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Backup &amp; Restore</h1>
        <p className="mt-1 text-sm text-slate-500">
          A backup is one .sql file with all your data. Keep copies off this computer
          too (USB stick or cloud storage).
        </p>
      </div>

      {error ? (
        <Card>
          <CardContent className="p-6 text-sm text-rose-600">{error}</CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardContent className="flex h-full flex-col gap-4 p-6">
            <div className="flex items-center gap-3">
              <DatabaseBackup className="h-6 w-6 text-[#268ddd]" />
              <h2 className="text-lg font-bold text-slate-800">Backup</h2>
            </div>
            <p className="text-sm text-slate-500">
              Downloads all your data as a .sql file. A copy is also kept on this
              computer (the last 20).
            </p>
            <div className="mt-auto">
              <Button variant="premium" onClick={handleBackup} disabled={busy !== null}>
                <Download /> {busy === "backup" ? "Creating backup..." : "Download Backup"}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex h-full flex-col gap-4 p-6">
            <div className="flex items-center gap-3">
              <RotateCcw className="h-6 w-6 text-rose-500" />
              <h2 className="text-lg font-bold text-slate-800">Restore</h2>
            </div>
            <p className="text-sm text-slate-500">
              Replaces <strong>all</strong> current data with a backup file. Your
              current data is saved as a safety copy first.
            </p>
            <input
              ref={fileInput}
              type="file"
              accept=".sql,application/sql,text/plain"
              aria-label="Backup file"
              className="text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-200"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <div className="mt-auto">
              <Button
                variant="outline"
                onClick={restoreFromFile}
                disabled={!file || busy !== null}
                className="border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
              >
                <Upload /> {busy === "restore" ? "Restoring..." : "Restore from File"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className={dataCardHeaderClass}>
          <CardTitle className={dataCardTitleClass}>Backups on this computer</CardTitle>
          {folder ? <span className="text-xs text-slate-400">{folder}</span> : null}
        </CardHeader>
        <CardContent className={dataCardContentClass}>
          <Table>
            <TableHeader>
              <TableRow className={dataTableHeaderRowClass}>
                <TableHead>Created</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Size</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {backups.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={4}>
                    <TableEmptyState
                      icon={History}
                      message="No backups yet."
                      description="Click Download Backup to make the first one."
                    />
                  </TableCell>
                </TableRow>
              ) : (
                backups.map((b) => (
                  <TableRow key={b.name}>
                    <TableCell className="text-slate-700">{formatWhen(b.createdAt)}</TableCell>
                    <TableCell>
                      {b.kind === "pre-restore" ? (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                          Safety copy (before restore)
                        </span>
                      ) : (
                        <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700">
                          Backup
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-slate-600">
                      {formatSize(b.size)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" asChild>
                          <a href={`/api/backup/file?name=${encodeURIComponent(b.name)}`}>
                            <Download /> Download
                          </a>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() => restoreStored(b.name)}
                        >
                          <RotateCcw /> Restore
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
