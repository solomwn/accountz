import { revalidatePath } from "next/cache";
import { readStoredBackup, restoreBackup } from "@/lib/backup";

export const dynamic = "force-dynamic";

/**
 * Restore from an uploaded .sql file (form field "file") or from a backup
 * saved on this computer (form field "name").
 */
export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    const name = form.get("name");
    let sql: string;
    if (file instanceof File && file.size > 0) {
      sql = await file.text();
    } else if (typeof name === "string" && name) {
      sql = (await readStoredBackup(name)).toString("utf8");
    } else {
      return Response.json({ error: "Choose a backup file first." }, { status: 400 });
    }

    const result = await restoreBackup(sql);
    revalidatePath("/", "layout");
    return Response.json(result);
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Restore failed." },
      { status: 500 }
    );
  }
}
