import { NextResponse } from "next/server";
import { DEFAULT_SETTINGS } from "@/lib/defaults";
import { SETTING_FIELDS } from "@/lib/settings-meta";
import { loadSettings, saveSettings } from "@/lib/store";
import type { RuntimeSettings } from "@/lib/types";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ settings: loadSettings(), fields: SETTING_FIELDS, defaults: DEFAULT_SETTINGS });
}

export async function PUT(request: Request) {
  try {
    const body = (await request.json()) as { settings?: RuntimeSettings; reset?: boolean };
    const next = body.reset ? DEFAULT_SETTINGS : body.settings;
    if (!next) return NextResponse.json({ error: "Send settings or reset: true." }, { status: 400 });
    saveSettings(next);
    return NextResponse.json({ settings: loadSettings() });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save settings." }, { status: 400 });
  }
}
