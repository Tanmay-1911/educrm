-- The student page shows each counsellor's own queue, so these keep that question short.
CREATE INDEX leads_owner_waiting ON leads(owner_id, waiting_since) WHERE waiting_since IS NOT NULL;
CREATE INDEX leads_owner_next ON leads(owner_id, next_action_at) WHERE next_action_at IS NOT NULL;
