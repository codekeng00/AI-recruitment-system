import { readdir, readFile } from "node:fs/promises"
import path from "node:path"
import { NextResponse } from "next/server"

export const runtime = "nodejs"

const OUTBOX_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "data", "outbox")

export async function GET() {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ status: "failed", reason: "Outbox listing is disabled in production." }, { status: 404 })
  }

  try {
    const names = await readdir(OUTBOX_DIR)
    const records = await Promise.all(
      names
        .filter(name => name.endsWith(".json"))
        .sort()
        .reverse()
        .slice(0, 50)
        .map(async name => {
          const payload = await readFile(path.join(OUTBOX_DIR, name), "utf8")
          return { file: name, ...JSON.parse(payload) }
        }),
    )

    return NextResponse.json({ status: "ok", records })
  } catch (error) {
    if (error?.code === "ENOENT") {
      return NextResponse.json({ status: "ok", records: [] })
    }
    return NextResponse.json(
      { status: "failed", reason: error instanceof Error ? error.message : "Unable to read outbox." },
      { status: 500 },
    )
  }
}
