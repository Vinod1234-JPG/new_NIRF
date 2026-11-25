# Target database model and migration status

No migrations were applied in this work. Existing migrations contain superseded submission/approval concepts and broad developer privileges; they are not accepted as the new schema.

Required entities: departments; active memberships and five roles; category assignments; cycles; versioned templates, source fields and cell mappings; typed category records; revisions; private evidence; staged import jobs/errors/changes and idempotency keys; export jobs; formula definitions/dependencies/results; metric/configuration versions; append-only audit events.

Use typed domain columns for validated facts, constraints and joins; controlled JSONB for versioned configuration. Department/cycle/revision/provenance metadata belongs in the database, not new source XLSX columns. Unknown ownership remains unresolved and inaccessible.

No human approval tables/states in the target schema. Existing history needs non-destructive migration planning before replacement. RLS must test Dean read parity/write denial, developer separation, departmental ownership and coordinator category assignments. Private bucket policies must enforce the same constraints.
