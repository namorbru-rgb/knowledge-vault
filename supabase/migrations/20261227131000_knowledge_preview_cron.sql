-- Holt fehlende Vorschaubilder im Hintergrund: je Lauf höchstens acht Einträge,
-- je Eintrag höchstens fünf Versuche. Ohne offene Einträge entfällt der Aufruf.
select cron.schedule('family-hub-previews', '* * * * *', $job$
  select net.http_post(
    url := 'https://nixakeaiibzhesdwtelw.supabase.co/functions/v1/knowledge-inbox',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-token', (select decrypted_secret from vault.decrypted_secrets where name = 'family_hub_cron')),
    body := '{"action":"sweep"}'::jsonb, timeout_milliseconds := 50000)
  where exists (select 1 from public.kv_videos where preview_path is null and preview_attempts < 5 and preview_next_at <= now())
     or exists (select 1 from public.kv_links where preview_path is null and preview_attempts < 5 and preview_next_at <= now());
$job$);
