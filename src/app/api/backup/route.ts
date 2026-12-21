import { createBackup } from "@/lib/backup";

export const dynamic = "force-dynamic";

/** Create a new backup and download it. */
export async function GET() {
  try {
    const { name, content } = await createBackup();
    return new Response(new Uint8Array(content), {
      headers: {
        "Content-Type": "application/sql; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return new Response(error instanceof Error ? error.message : "Backup failed.", {
      status: 500,
    });
  }
}
