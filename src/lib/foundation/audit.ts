import { createAdminClient } from '@/lib/supabase/admin'

/** Metadata is minimised: ids, counts and enums only. The database refuses personal-data and secret-looking keys. */
export type AuditMetadata = Record<string, string | number | boolean | null>

export interface AuditEntry {
  actorId: string | null
  actorRole: string | null
  action: string
  entityType: string
  entityId?: string | null
  outcome?: 'ok' | 'denied' | 'error'
  metadata?: AuditMetadata
}

/** Best effort: an audit failure is logged but never blocks the user action (the DB write itself is append-only and service-role only). */
export async function recordAudit(entry: AuditEntry): Promise<boolean> {
  const { error } = await createAdminClient().rpc('audit_record', {
    p_actor: entry.actorId, p_role: entry.actorRole, p_action: entry.action, p_entity_type: entry.entityType,
    p_entity_id: entry.entityId ?? null, p_outcome: entry.outcome ?? 'ok', p_metadata: entry.metadata ?? {},
  })
  if (error) console.error('[audit] failed', error.code)
  return !error
}
