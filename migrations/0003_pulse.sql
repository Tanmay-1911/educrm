-- Lets a screen ask "has anything changed?" by reading a few rows instead of loading the whole list again.
CREATE INDEX chats_lead ON chats(lead_id, last_seen);
ALTER TABLE leads ADD COLUMN v INTEGER NOT NULL DEFAULT 0;
CREATE TABLE pulse (owner_id TEXT PRIMARY KEY, v INTEGER NOT NULL) WITHOUT ROWID;

CREATE TRIGGER event_added AFTER INSERT ON events BEGIN UPDATE leads SET v=v+1 WHERE id=NEW.lead_id; END;
CREATE TRIGGER lead_added AFTER INSERT ON leads BEGIN
  INSERT INTO pulse (owner_id,v) VALUES (COALESCE(NEW.owner_id,''),1) ON CONFLICT(owner_id) DO UPDATE SET v=v+1;
END;
CREATE TRIGGER lead_changed AFTER UPDATE ON leads BEGIN
  INSERT INTO pulse (owner_id,v) VALUES (COALESCE(NEW.owner_id,''),1) ON CONFLICT(owner_id) DO UPDATE SET v=v+1;
END;
CREATE TRIGGER lead_moved AFTER UPDATE OF owner_id ON leads WHEN OLD.owner_id IS NOT NEW.owner_id BEGIN
  INSERT INTO pulse (owner_id,v) VALUES (COALESCE(OLD.owner_id,''),1) ON CONFLICT(owner_id) DO UPDATE SET v=v+1;
END;

-- These let a screen read the few rows it shows, not every student. Database reads are what the free plan limits.
DROP INDEX leads_owner;
DROP INDEX leads_team;
CREATE INDEX leads_owner ON leads(owner_id, stage, COALESCE(waiting_since,next_action_at,created_at));
CREATE INDEX leads_team ON leads(team_id, stage, COALESCE(waiting_since,next_action_at,created_at));
CREATE INDEX leads_stage ON leads(stage, COALESCE(waiting_since,next_action_at,created_at));
CREATE INDEX leads_owner_new ON leads(owner_id, created_at);
CREATE INDEX leads_team_new ON leads(team_id, created_at);
CREATE INDEX leads_new ON leads(created_at);
CREATE INDEX leads_waiting ON leads(waiting_since) WHERE waiting_since IS NOT NULL;
CREATE INDEX leads_next ON leads(next_action_at) WHERE next_action_at IS NOT NULL;
