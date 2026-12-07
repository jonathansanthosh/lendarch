# Runtime settings

File: `config/runtime_settings.json`. Schema: `schemas/runtime_settings.schema.json`.

One object, no extra fields. The desk reads it on every underwrite, including webhook posts. Each field is explained on the Settings screen; the schema enforces the type and the numeric range. `webhook_shared_secret` may be an empty string, which leaves the local endpoint open. `document_model_uri` is the pinned local model that extracts Tier 2 pages. It defaults to `hf:Qwen/Qwen2.5-3B-Instruct-GGUF:Q4_K_M`. List fields are arrays of strings: excluded deposit phrases, liquid account subtypes, and excluded account subtypes.
