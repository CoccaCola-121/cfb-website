# Recruiting archives

Uses the existing `LEAGUE_DB` D1 binding. No additional Cloudflare service, secret, bucket, or subscription is required. The archive tables are created automatically.

After deployment, open Settings → Archive Center → Archive current cycle. Archive the completed cycle again to capture final results. View public history at `/archives.html`. Recruiting-stage changes archive first and stop if archiving fails. The testing actions Reset class file and Reset all offers do not archive; direct CSV replacement is not automatically archived either.

The roster must include its season. Each season has separate HS, transfer, and CPR snapshots. Archiving the same cycle replaces its snapshot. The latest 20 season numbers are retained; older seasons are removed automatically. Each cycle is limited to 20 MB of JSON, keeping payload storage at most approximately 1.2 GB, plus database overhead. D1 allowance is shared with live data and logs; review D1 storage/usage periodically. This does not guarantee a fixed total bill under unlimited traffic.

Snapshots include player identity, team commitment, offer text, coach names recorded on offers, promises, rescinds, and edit history. They omit account records, authentication data, pending moderation approvals, and roster imports. Archives are public/read-only; only commissioners can create/update snapshots. Player links remain valid until their season is removed. Downloads remain available for permanent offline retention.

## Personal recruiting history

My Commits → Past cycles shows the signed-in coach's archived commitments, grouped by the school they coached in the selected season and recruiting stage. Players expand to show their original offer and promises, with a link to the public archive. The personal endpoint requires Discord authentication and uses private, non-cacheable responses. A coach without a current team can still access recruiting history after signing in.

New archives preserve the original offer's Discord coach ID. Changing schools or replacing a school's coach does not transfer that history. Commissioner-approved Discord account replacement carries the former account's history to the replacement account. New offers saved through the legacy state endpoint receive their coach ID from the authenticated writer; callers cannot change an existing offer's ownership.

Older snapshots saved only coach names. They are linked when the recorded name matches exactly one registered account, including saved prior names; ambiguous or missing names remain unlinked. These archive-specific links are saved in `recruiting_archive_coaches`, so later profile or school changes do not reassign past results. Current team ownership is never used to guess historical credit. Name aliases are retained on subsequent Discord sign-ins. Personal history uses the same 20-season archive retention.

No existing live offers or commitments are changed by archiving. Rescinds and commitments do not run against archived snapshots.
