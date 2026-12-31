# PlacesPlus cloud profiles

This additive development branch preserves the legacy browser dataset. The existing map, filters and layout remain unchanged. Signing in does not upload existing browser data; the explicit local import merges rather than replaces cloud data.

## Current environment
Free Supabase project provisioned in Europe. Migrations 001 and 002 were applied in order. The public browser URL and publishable key are in cloud-config.js; no secret or service-role key is needed by the browser.
Registration uses a username and password and a reserved, non-deliverable internal identifier; actual email addresses are rejected by a database trigger. The site permits account requests, not direct membership. Supabase email confirmation is disabled specifically for this username-only workflow, and anonymous sign-in is disabled. Users must receive owner approval before any private map, profile list or share access. Forgotten passwords require a manual reset.

## Remaining setup and verification
1. Keep deployments isolated until the preview is checked. Create the owner's username/password through the app, then verify the identity and bootstrap that exact auth UUID into profiles and places_admins from the Supabase dashboard. Do not grant admin to an unverified requester.
2. Test two accounts: private data isolation, approved membership, conflict handling, signed photo upload/display, explicit sharing and import, logout and login after reload. Use synthetic data first.
3. Export each existing browser's JSON backup before any migration, then explicitly copy local places into the appropriate cloud account. No automatic import or overwrite.
4. Existing external image URLs remain external; newly added image files and embedded data URLs are compressed and uploaded to private storage.

Live backend verification: an unapproved synthetic username received a session and could request access, but could not list profiles, travel data or shares, save data or self-approve. A rollback-only SQL test verified approved account isolation, explicit sharing, independent saves, and revision conflict handling. No real place data was transmitted in these tests.
