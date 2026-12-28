# Deployment order

1. `20261013185309_family_hub.sql`: additive Hub tables and restrictive Knowledge/Storage fences.
2. `20261013200054_family_hub_runtime.sql`: live-session enforcement and private push outbox.
3. `20261013201144_family_hub_rpc_hardening.sql`: invoker RPC wrappers/private implementations.
4. `20261013202206_family_hub_extraction_limits.sql`: database-enforced extraction quota.
5. `20261013202642_knowledge_media_owner_paths.sql`: worker-safe photo ownership/path constraint.

Later migrations are applied in file order. `20261227140000_health_care_profiles.sql`
(shared profiles for relatives without an account, state notes) must be live before
the frontend that uses it; the same goes for the Edge Function `family-chat`
(`verify_jwt` off, it checks the personal session itself).

Deployment also stores newly generated VAPID/cron credentials in Supabase Vault and
registers a one-minute cron job; credential values are never committed. Existing
Knowledge data and Storage metadata are snapshotted in a non-exposed backup schema
before the first live application. Real profiles are created explicitly by users.

Later: `20261227130000_knowledge_library.sql` adds the Wissen library (search, topics,
preview pictures, saving, AI access) and its background job. Deploy the function
`knowledge-inbox` first, and the migration before a frontend that uses it.

`20261228070000_knowledge_insights.sql` adds the evaluation of saved links (summary, key
points, checked claims) and its one-minute cron job. Deploy the function `knowledge-insight`
first (`verify_jwt` off, it checks the cron secret itself). The app works without both.
