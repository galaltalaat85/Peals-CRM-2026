# Pearls Construction CRM

Files:
- index.html   the CRM (dashboard, leads, pipeline, analytics, team). The logo is built in.
- api/leads.js the server function that saves leads and the team in Upstash Redis
- logo.png     the light logo, cropped (the white and light logos and the favicon are embedded in index.html)

Environment variables (Vercel > Project > Settings > Environment Variables):
- CRM_PASSWORD  the ADMIN password
- KV_REST_API_URL and KV_REST_API_TOKEN  added automatically when you connect Upstash Redis in the Storage tab
- ADMIN_NAME (optional)  the admin's name shown in activity logs, e.g. Galal. Default: Admin

## Signing in
- Admin: leave Email empty and type CRM_PASSWORD. The admin sees every lead, assigns leads and manages the team.
- Business development team: each person signs in with their own email and password.
  They see and edit only the leads assigned to them. Leads they add are assigned to them.

## Stages
- Three stages: Under Review, Bid, No Bid. New leads start at Under Review.
- A Bid lead also has a Bid status: In Progress, Signed or Closed (shown only when the stage is Bid).
- Open = Under Review or Bid · In Progress. Win rate = Signed ÷ (Signed + Closed).
- The CRM shows lead counts only. Values saved on older leads are kept in the database but no longer shown or exported.
- Older leads from the previous pipeline are shown at the nearest new stage when they load:
  New, Try to reach, Contacted, Qualified, On hold → Under Review; Proposal, Negotiation → Bid · In Progress;
  Won → Bid · Signed; Lost → Bid · Closed; Not qualified → No Bid. A lead that already had the separate
  Status field set uses that instead. The database changes only when a lead is saved; the old stage is kept as legacyStage.

## Lead fields
- Name, Company, Phone, Email, Project type, State, Project link, Source, Stage (+ Bid status),
  Next follow-up, Assigned to, Project description.
- Project link is clickable; State shows as a badge with its own filter and chart.
- Location was removed from the form. Values already saved stay in the database but are no longer shown.

## Import leads (CSV) — admin only
- The upload icon next to "Download leads" on the page header opens a CSV file.
- Columns (first row) use the form's field names: Name, Company, Phone, Email, Project type, State, Project link, Source,
  Stage, Next follow-up, Assigned to, Project description. A file from "Download leads" also works (Project, Follow-up).
- Checks per row: Name and Phone not empty; Email valid if given; Next follow-up as MM/DD/YYYY; Project type, Source,
  Stage (Under Review, Bid, No Bid, or "Bid · In Progress / Signed / Closed") and Assigned to must match the form's lists.
  Rows with problems are shown in the preview and never saved.
- Duplicates are matched by Project link (also within the file). They are skipped unless "Replace leads that have the
  same Project link" is ticked; then the existing lead is updated and its history kept.
- Imported leads are saved exactly like leads added by hand; a final report lists what was saved and why each row failed.

## Team and assigning leads
- Leads can only be assigned to Awaad, Valeria and Joe. Older spellings (Awad, Yassin, Joe (Yassin), or a fuller name containing one of
  these) are updated automatically and stay linked to the same login. Leads held by anyone else become Unassigned; the old
  assignment is kept in the activity log and in the lead's formerAssignee field. The list is ASSIGNEES at the top of api/leads.js.
- Team page (admin only): optionally create a login (email + password) for each of them, reset passwords, or remove a login.
  Removing a login keeps their leads assigned to them.
- Open a lead and choose "Assigned to". If the person has a login, select "Email them" after saving to open a ready email with the lead details.
- The Team page shows each person's leads, open value, wins, win rate and overdue follow-ups. Select a row to see their leads.
- Every activity entry records who did it.

Optional: to skip the login screen, put the admin password in index.html on the line
  const BUILT_IN_PASSWORD='';
Anyone who opens the page can read it there.

## Brand
- Colours from the logo: navy #272F44, slate #9EACBA, off-white #F7F7F7 (CSS variables at the top of index.html).
- Font: Poppins. Stage colours are calm navy/slate shades; amber and red are used only for warnings (follow-ups due today / overdue).
