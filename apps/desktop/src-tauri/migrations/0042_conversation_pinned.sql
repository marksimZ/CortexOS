ALTER TABLE conversations ADD COLUMN pinned_at TEXT;
CREATE INDEX IF NOT EXISTS idx_conversations_workspace_pinned
  ON conversations(workspace_id, pinned_at DESC, updated_at DESC);

-- Keep child history immutable while its owning node or edge exists.
DROP TRIGGER immutable_knowledge_versions_delete;
CREATE TRIGGER immutable_knowledge_versions_delete BEFORE DELETE ON knowledge_versions
WHEN EXISTS (SELECT 1 FROM knowledge_nodes WHERE id = OLD.node_id)
BEGIN SELECT RAISE(ABORT,'Knowledge versions are immutable'); END;

DROP TRIGGER immutable_knowledge_approvals_delete;
CREATE TRIGGER immutable_knowledge_approvals_delete BEFORE DELETE ON knowledge_approval_events
WHEN EXISTS (SELECT 1 FROM knowledge_nodes WHERE id = OLD.node_id)
BEGIN SELECT RAISE(ABORT,'Knowledge approvals are immutable'); END;

DROP TRIGGER immutable_context_item_delete;
CREATE TRIGGER immutable_context_item_delete BEFORE DELETE ON context_knowledge_items
WHEN EXISTS (SELECT 1 FROM knowledge_nodes WHERE id = OLD.node_id)
BEGIN SELECT RAISE(ABORT,'Context references are immutable'); END;

DROP TRIGGER retrieval_immutable_delete;
CREATE TRIGGER retrieval_immutable_delete BEFORE DELETE ON retrieval_results
WHEN EXISTS (SELECT 1 FROM knowledge_nodes WHERE id = OLD.node_id)
BEGIN SELECT RAISE(ABORT,'Retrieval results are immutable'); END;

DROP TRIGGER source_link_delete;
CREATE TRIGGER source_link_delete BEFORE DELETE ON knowledge_source_links
WHEN EXISTS (SELECT 1 FROM knowledge_nodes WHERE id = OLD.node_id)
BEGIN SELECT RAISE(ABORT,'Source links are immutable'); END;

DROP TRIGGER knowledge_validity_delete;
CREATE TRIGGER knowledge_validity_delete BEFORE DELETE ON knowledge_validity
WHEN EXISTS (SELECT 1 FROM knowledge_nodes WHERE id = OLD.node_id)
BEGIN SELECT RAISE(ABORT,'Knowledge validity is immutable'); END;

DROP TRIGGER knowledge_snapshot_item_delete;
CREATE TRIGGER knowledge_snapshot_item_delete BEFORE DELETE ON knowledge_snapshot_items
WHEN EXISTS (SELECT 1 FROM knowledge_nodes WHERE id = OLD.node_id)
BEGIN SELECT RAISE(ABORT,'Knowledge snapshot items are immutable'); END;

DROP TRIGGER immutable_knowledge_edges_delete;
CREATE TRIGGER immutable_knowledge_edges_delete BEFORE DELETE ON knowledge_edge_versions
WHEN EXISTS (SELECT 1 FROM knowledge_edges WHERE id = OLD.edge_id)
BEGIN SELECT RAISE(ABORT,'Relationship versions are immutable'); END;

DROP TRIGGER knowledge_snapshot_conflict_delete;
CREATE TRIGGER knowledge_snapshot_conflict_delete BEFORE DELETE ON knowledge_snapshot_relations
WHEN EXISTS (SELECT 1 FROM knowledge_edges WHERE id = OLD.edge_id)
BEGIN SELECT RAISE(ABORT,'Knowledge snapshot relationships are immutable'); END;

CREATE TRIGGER delete_knowledge_edge_history AFTER DELETE ON knowledge_edges
BEGIN
  DELETE FROM knowledge_snapshot_relations WHERE edge_id = OLD.id;
  DELETE FROM knowledge_edge_versions WHERE edge_id = OLD.id;
END;

CREATE TRIGGER delete_knowledge_dependents AFTER DELETE ON knowledge_nodes
BEGIN
  DELETE FROM knowledge_edges WHERE id IN (
    SELECT edge_id FROM knowledge_edge_versions
    WHERE workspace_id = OLD.workspace_id AND (from_node_id = OLD.id OR to_node_id = OLD.id)
  );
  DELETE FROM knowledge_positions WHERE node_id = OLD.id;
  DELETE FROM knowledge_snapshot_items WHERE node_id = OLD.id;
  DELETE FROM context_knowledge_items WHERE node_id = OLD.id;
  DELETE FROM retrieval_results WHERE node_id = OLD.id;
  DELETE FROM rag_vectors WHERE node_id = OLD.id;
  DELETE FROM rag_chunks WHERE node_id = OLD.id;
  DELETE FROM model_cloud_vectors WHERE node_id = OLD.id;
  DELETE FROM model_cloud_knowledge WHERE node_id = OLD.id;
  DELETE FROM source_managed_knowledge WHERE node_id = OLD.id;
  DELETE FROM knowledge_source_links WHERE node_id = OLD.id;
  DELETE FROM knowledge_validity WHERE node_id = OLD.id;
  DELETE FROM knowledge_approval_events WHERE node_id = OLD.id;
  DELETE FROM knowledge_versions WHERE node_id = OLD.id;
END;
