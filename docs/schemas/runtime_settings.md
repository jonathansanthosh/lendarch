# Runtime settings

File: `config/runtime_settings.json`. Schema: `schemas/runtime_settings.schema.json`.

One object, no extra fields. The desk reads it on every underwrite, including webhook posts. Each field is explained on the Settings screen; the schema enforces the type and the numeric range. `webhook_shared_secret` may be an empty string, which leaves the local endpoint open. List fields are arrays of strings: excluded deposit phrases, liquid account subtypes, and excluded account subtypes.
