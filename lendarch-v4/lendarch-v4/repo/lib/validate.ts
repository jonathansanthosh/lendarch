import fs from "fs";
import path from "path";
import Ajv, { type ErrorObject, type ValidateFunction } from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { fromRoot } from "./paths";
import type { GuidelineBook, RuntimeSettings } from "./types";

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);

const cache = new Map<string, ValidateFunction>();

function compiler(name: string): ValidateFunction {
  const existing = cache.get(name);
  if (existing) return existing;
  const file = fromRoot("schemas", `${name}.schema.json`);
  const schema = JSON.parse(fs.readFileSync(file, "utf8"));
  const validate = ajv.compile(schema);
  cache.set(name, validate);
  return validate;
}

function messages(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((error) => `${error.instancePath || "/"} ${error.message ?? "is invalid"}`);
}

export function validateSettings(settings: unknown): string[] {
  const validate = compiler("runtime_settings");
  return validate(settings) ? [] : messages(validate.errors);
}

export function validateGuidelineBook(book: unknown): string[] {
  const validate = compiler("investor_guidelines");
  return validate(book) ? [] : messages(validate.errors);
}

export function validateLoanPackage(pkg: unknown): string[] {
  const validate = compiler("loan_package");
  return validate(pkg) ? [] : messages(validate.errors);
}

export function validateWorksheet(worksheet: unknown): string[] {
  const validate = compiler("underwriting_worksheet");
  return validate(worksheet) ? [] : messages(validate.errors);
}

export function schemaCatalog(): { name: string; file: string }[] {
  const dir = fromRoot("schemas");
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".schema.json"))
    .map((file) => ({ name: file.replace(/\.schema\.json$/, ""), file: path.posix.join("schemas", file) }));
}

export function assertValidSettings(settings: RuntimeSettings) {
  const errors = validateSettings(settings);
  if (errors.length) throw new Error(errors.join("; "));
}

export function assertValidGuidelines(book: GuidelineBook) {
  const errors = validateGuidelineBook(book);
  if (errors.length) throw new Error(errors.join("; "));
}
