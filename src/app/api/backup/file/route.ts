import { readStoredBackup } from "@/lib/backup";

export const dynamic = "force-dynamic";

/** Download a backup saved on this computer. */
export async function GET(request: Request) {
  const name = new URL(request.url).searchParams.get("name") ?? "";
  try {
    const content = await readStoredBackup(name);
    return new Response(new Uint8Array(content), {
      headers: {
        "Content-Type": "application/sql; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response("Backup not found.", { status: 404 });
  }
}
