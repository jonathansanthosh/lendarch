import fs from "fs";
import path from "path";
import { fromRoot } from "./paths";
import type { GuidelineBook, InvestorGuideline, RuntimeSettings } from "./types";
import { validateGuidelineBook, validateSettings } from "./validate";

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

function writeJson(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

export function settingsPath() {
  return fromRoot("config", "runtime_settings.json");
}

export function guidelinesPath() {
  return fromRoot("config", "investor_guidelines.json");
}

/** The Gemini cloud option was removed. Older settings files may still carry its keys; drop them so they still load. */
function dropRemovedSettings(settings: RuntimeSettings): RuntimeSettings {
  const legacy = settings as RuntimeSettings & { gemini_model?: unknown; allow_cloud_models?: unknown };
  delete legacy.gemini_model;
  delete legacy.allow_cloud_models;
  if (Array.isArray(legacy.llm_chain)) legacy.llm_chain = legacy.llm_chain.filter((p) => p === "ollama" || p === "local");
  return legacy;
}

export function loadSettings(): RuntimeSettings {
  const settings = dropRemovedSettings(readJson<RuntimeSettings>(settingsPath()));
  const errors = validateSettings(settings);
  if (errors.length) {
    throw new Error(`runtime_settings.json failed schema validation: ${errors.join("; ")}`);
  }
  return settings;
}

export function saveSettings(settings: RuntimeSettings) {
  const errors = validateSettings(settings);
  if (errors.length) {
    throw new Error(errors.join("; "));
  }
  writeJson(settingsPath(), settings);
}

export function loadGuidelines(): GuidelineBook {
  const book = readJson<GuidelineBook>(guidelinesPath());
  const errors = validateGuidelineBook(book);
  if (errors.length) {
    throw new Error(`investor_guidelines.json failed schema validation: ${errors.join("; ")}`);
  }
  return book;
}

export function saveGuidelines(book: GuidelineBook) {
  const errors = validateGuidelineBook(book);
  if (errors.length) {
    throw new Error(errors.join("; "));
  }
  writeJson(guidelinesPath(), book);
}

export function upsertGuideline(key: string, rule: InvestorGuideline) {
  const book = loadGuidelines();
  book[key] = rule;
  saveGuidelines(book);
  return book;
}

export function deleteGuideline(key: string) {
  const book = loadGuidelines();
  if (!book[key]) {
    throw new Error(`No guideline named ${key}`);
  }
  delete book[key];
  saveGuidelines(book);
  return book;
}

export function dataDir(...parts: string[]) {
  const dir = fromRoot("data", ...parts);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function writeRecord(folder: string, id: string, value: unknown) {
  writeJson(path.join(dataDir(folder), `${id}.json`), value);
}

export function readRecord<T>(folder: string, id: string): T | null {
  const file = path.join(dataDir(folder), `${id}.json`);
  if (!fs.existsSync(file)) return null;
  return readJson<T>(file);
}

export function listRecords<T>(folder: string): T[] {
  const dir = dataDir(folder);
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => readJson<T>(path.join(dir, name)));
}

export function deleteRecord(folder: string, id: string) {
  const file = path.join(dataDir(folder), `${id}.json`);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}
