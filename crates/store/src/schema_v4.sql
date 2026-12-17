INSERT INTO settings(key, value, updated_at)
SELECT 'subscription_auto_update', 'true', 0
WHERE EXISTS (
    SELECT 1 FROM profiles
    WHERE deleted_at IS NULL AND kind <> 'file' AND auto_update_hours > 0
)
ON CONFLICT(key) DO NOTHING;
