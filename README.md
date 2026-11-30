# Pearls Construction CRM

Files:
- index.html   the CRM (dashboard, leads, pipeline, analytics, team). The logo is built in.
- api/leads.js the server function that saves leads and the team in Upstash Redis
- logo.png     your logo, cropped (optional, already embedded in index.html)

Environment variables (Vercel > Project > Settings > Environment Variables):
- CRM_PASSWORD  the ADMIN password
- KV_REST_API_URL and KV_REST_API_TOKEN  added automatically when you connect Upstash Redis in the Storage tab
- ADMIN_NAME (optional)  the admin's name shown in activity logs, e.g. Galal. Default: Admin

## Signing in
- Admin: leave Email empty and type CRM_PASSWORD. The admin sees every lead, assigns leads and manages the team.
- Business development team: each person signs in with their own email and password.
  They see and edit only the leads assigned to them. Leads they add are assigned to them.

## Lead fields
- Project link: a clickable link on the lead (table, pipeline card and lead panel).
- State: the US state the lead is in, shown as a badge. Filter leads by state; Analytics shows leads by state.
- Status: Under Review, Bid or No Bid. A "Bid" lead also has a bid status: In Progress, Signed or Closed Lost.
  Filter by status; Analytics shows the breakdown. This is separate from the pipeline stage.

## Team and assigning leads
- Leads can only be assigned to Awad, Valeria and Joe (Yassin). The list is ASSIGNEES at the top of api/leads.js.
- Team page (admin only): optionally create a login (email + password) for each of them, reset passwords, or remove a login.
  Removing a login keeps their leads assigned to them.
- Open a lead and choose "Assigned to". If the person has a login, select "Email them" after saving to open a ready email with the lead details.
- The Team page shows each person's leads, open value, wins, win rate and overdue follow-ups. Select a row to see their leads.
- Every activity entry records who did it.

Optional: to skip the login screen, put the admin password in index.html on the line
  const BUILT_IN_PASSWORD='';
Anyone who opens the page can read it there.
