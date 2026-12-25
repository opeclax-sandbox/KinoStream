<!-- coderabbit-ai-generated:v1 -->

# Recover duplicate active rooms in Preview

The Preview deploy runs a read-only D1 preflight before applying migrations. Migration 0004 requires at most one scheduled or live room per creator. Use this procedure only for the isolated Preview Worker and `kinostream-preview-db`.

1. Coordinate a maintenance window with Preview operators and pause live starts while reconciling rooms and applying the migration. If the deployed Worker predates the live-input cleanup, keep starts paused until the new Worker is serving traffic.
2. In the Preview D1 console, identify the rooms and their provider references:

   ```sql
   SELECT id, creator_id, status, stream_provider, provider_room_ref, created_at
   FROM live_rooms
   WHERE status IN ('scheduled','live')
     AND creator_id IN (
       SELECT creator_id FROM live_rooms
       WHERE status IN ('scheduled','live')
       GROUP BY creator_id HAVING COUNT(*) > 1
     )
   ORDER BY creator_id, created_at, id;
   ```

3. Confirm which room and provider input should remain active with the creator or Preview operator. Check for shared provider references before disabling anything. For each extra input, confirm in the provider dashboard that it is disabled, already absent, or deliberately retained by the surviving room. If the mapping or provider state is unclear, stop and reconcile it before changing D1. Do not share ingest keys in logs or tickets.
4. After confirming the provider state, mark only the reviewed extra D1 rows ended and set their `ended_at` timestamp. Constrain any update to the exact room and creator IDs and to rows still scheduled or live. Keep the surviving room and retain the historical rows.
5. Run the query again and confirm it returns no rows. Rerun the Preview rollout and confirm the migration and API verification succeed before resuming live starts. If another duplicate appeared, repeat the reconciliation; the database index remains the final guard.
