# פעילויות בדיקה שהוסתרו מחשבון הבעלים (14.12.2026)

באישור הבעלים נמחקו 11 שורות חברוּת (memberships) של הבעלים בפעילויות המסומנות `is_test = true`.
הפעילויות עצמן והנתונים שלהן לא השתנו. Heleni Jewelry לא שונתה.

| org_id | שם | סוג | role | created_at |
|---|---|---|---|---|
| 2189c35e-bfa0-48e3-b2ef-e858a1f9968e | בדיקה | creator | owner | 2026-11-08 23:44:00.407687+00 |
| 41d40771-89f0-4b5e-9628-48807b6faec2 | המנטור | store | owner | 2026-11-10 19:49:50.507433+00 |
| 740a4890-da82-477c-8d27-20e558ccf925 | המנטור | store | owner | 2026-11-10 19:50:36.109771+00 |
| a8dfe887-e020-4625-92b1-b50cd3420803 | דניאל | creator | owner | 2026-11-10 20:05:29.00327+00 |
| 90308739-3261-46c1-9d07-1c87c5822365 | דניאל | creator | owner | 2026-11-10 20:07:08.651366+00 |
| be165217-25e7-499e-a7d2-9721462d0322 | המנטור | store | owner | 2026-11-11 07:33:53.999828+00 |
| d7b6a9eb-2069-4b36-a65c-6316137a93a3 | המנטור של Clearwise | store | owner | 2026-11-11 07:36:17.127942+00 |
| e07c654c-5818-4094-bd01-355f67d55abc | יעקב | creator | owner | 2026-11-11 07:37:04.92266+00 |
| 01ecb497-f069-43bf-833d-4ec2a22d3202 | המנטור | store | owner | 2026-11-11 08:14:22.229665+00 |
| dfdf7222-0a48-4c32-9ccb-e7fe8a01550a | המנטור של Clearwise | store | owner | 2026-11-11 08:40:48.2683+00 |
| 434a812a-4b94-460a-bdf4-1bee994b8f31 | המנטור של Clearwise | store | owner | 2026-11-11 09:13:50.003014+00 |

## שחזור פעילות אחת
```sql
insert into public.memberships(user_id, org_id, role, created_at)
select u.id, '<org_id>'::uuid, 'owner', '<created_at>'::timestamptz from auth.users u where u.email = '<owner email>';
```
