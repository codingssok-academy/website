# Preview parent login verification — 2026-09-08

- Scope: prepare one fake account for the user's manual Preview verification.
- Database: fresh-test only, `opcdcuedhwyuyhzaubpu`. No production DB access.
- Preview: https://codingssok-website-kba57md5c-director-6826s-projects.vercel.app
- Fake student name: 가짜통합학생
- Student ID: `11111111-1111-4111-8111-111111111111`
- Auth ID: `92651104-2198-43b9-a59d-c074f4926422`
- Ownership run: `32654e27-acd9-470d-8df2-0bb704753700`

Before creation, Auth users and students were checked to be empty. Created one fake Auth user and linked active student, issued a hashed parent access code, and verified the matching student through the verification RPC.

Actual deployed browser verification passed: submitted fake credentials on `/parent`, navigated to `/parent/dashboard`, and observed the fake student's name, Lv.1, September attendance with no records, and empty growth/artifact/message states. This is not verification of published Notion feedback or PDF access.

Account intentionally retained for user verification. Do not attach real student information. Any later cleanup must verify the exact IDs and ownership run above before removing this fake account. Parent code and API secret are not stored in this document. Clipboard secret was cleared after capture; used in process memory only.

No application source, migration, environment variable, push, or deployment changes. No new package. No application lint/type/build rerun because only this verification record changed; live RPC and browser checks are the relevant checks for this operation.
