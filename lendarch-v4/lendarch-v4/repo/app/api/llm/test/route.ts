import { NextResponse } from "next/server";
import { testBuiltInModel } from "@/lib/document-model";
import { testOllama } from "@/lib/llm/providers";
import { loadSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * POST /api/llm/test {provider: "ollama" | "local"} -> {ok, ms, model, message}
 * Sends one tiny prompt with no borrower data, so a loan officer can see a model works before using it.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { provider?: string };
  if (body.provider === "ollama") return NextResponse.json({ provider: "ollama", ...(await testOllama()) });
  if (body.provider === "local") {
    let modelId: string | undefined;
    try {
      modelId = loadSettings().document_model_uri || undefined;
    } catch {
      modelId = undefined;
    }
    return NextResponse.json({ provider: "local", ...(await testBuiltInModel(modelId)) });
  }
  return NextResponse.json({ ok: false, ms: 0, model: "", message: "Choose Ollama or the built-in model to test." }, { status: 400 });
}
