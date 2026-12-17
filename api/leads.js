// Vercel serverless function: stores Pearls CRM leads and the team in Upstash Redis.
// Needs these environment variables in Vercel:
//   CRM_PASSWORD                          the ADMIN password (you choose it)
//   KV_REST_API_URL / KV_REST_API_TOKEN   (added automatically when you connect Upstash Redis)
// Optional:
//   ADMIN_NAME                            name shown for the admin in activity logs (default "Admin")
//
// Who can do what:
//   Admin (signs in with CRM_PASSWORD): sees every lead, assigns leads, adds/removes team members.
//   Team member (signs in with own email + password): sees and edits only the leads assigned to them.

const crypto = require('crypto');

const DB_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const DB_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const LEADS = 'pears:leads';
// The only people leads can be assigned to. Each can optionally get a login on the Team page.
const ASSIGNEES = ['Awaad', 'Valeria', 'Joe'];
// Old spellings that were renamed. Stored names are updated in place (same email, same leads).
const RENAMED = { awad: 'Awaad', 'joe (yassin)': 'Joe', yassin: 'Joe' };
const fixName = n => (n && RENAMED[String(n).trim().toLowerCase()]) || n;
// Any spelling that contains one of these words belongs to that team member (e.g. "Valeria Gomez", "Joe").
const ALIASES = { awad: 'Awaad', awaad: 'Awaad', valeria: 'Valeria', yassin: 'Joe', joe: 'Joe' };
function canonical(n) {
  if (!n) return n;
  const f = fixName(n);
  if (ASSIGNEES.includes(f)) return f;
  for (const t of String(n).toLowerCase().replace(/[()]/g, ' ').split(/\s+/)) if (ALIASES[t]) return ALIASES[t];
  return n;
}

// One pass that rewrites renamed people in the database, so logins and leads stay linked.
async function applyRenames() {
  const users = parseHash(await redis(['HGETALL', USERS]));
  for (const u of users) {
    const c = canonical(u.name);
    if (c !== u.name && !users.some(x => x !== u && x.name === c)) { u.name = c; await redis(['HSET', USERS, u.email, JSON.stringify(u)]); }
  }
  const leads = parseHash(await redis(['HGETALL', LEADS]));
  const oldNames = Object.keys(RENAMED);
  for (const l of leads) {
    let changed = false;
    if (l.assignedName && canonical(l.assignedName) !== l.assignedName) { l.assignedName = canonical(l.assignedName); changed = true; }
    if (l.assignedBy && fixName(l.assignedBy) !== l.assignedBy) { l.assignedBy = fixName(l.assignedBy); changed = true; }
    (Array.isArray(l.activity) ? l.activity : []).forEach(a => {
      if (a.by && fixName(a.by) !== a.by) { a.by = fixName(a.by); changed = true; }
      if (typeof a.text === 'string') {
        const t = a.text.replace(/^(Assigned to )(.+)$/i, (m, p, n) => oldNames.includes(n.trim().toLowerCase()) ? p + RENAMED[n.trim().toLowerCase()] : m);
        if (t !== a.text) { a.text = t; changed = true; }
      }
    });
    // Leads held by someone who is no longer on the team go back to Unassigned.
    // The old assignment stays recorded in the activity log.
    const byEmail = l.assignedTo ? users.find(u => u.email === String(l.assignedTo).toLowerCase()) : null;
    const holder = canonical(l.assignedName || (byEmail ? byEmail.name : '') || '');
    if ((holder || l.assignedTo) && !ASSIGNEES.includes(holder)) {
      const was = holder || l.assignedTo;
      l.activity = [{ t: Date.now(), text: 'Unassigned (' + was + ' is no longer on the team)', by: 'System' }].concat(Array.isArray(l.activity) ? l.activity : []);
      l.assignedName = ''; l.assignedTo = ''; l.formerAssignee = was;
      changed = true;
    }
    if (changed) await redis(['HSET', LEADS, l.id, JSON.stringify(l)]);
  }
}
// Stage: review | bid | nobid. A Bid lead also has bidSub: progress | signed | closed.
const MAIN = ['review', 'bid', 'nobid'];
const SUBS = ['progress', 'signed', 'closed'];
// Older leads used a longer pipeline; each old stage maps to the nearest new one.
const OLD_MAP = { new: 'review', trying: 'review', contacted: 'review', qualified: 'review', onhold: 'review',
  proposal: 'progress', negotiation: 'progress', won: 'signed', lost: 'closed', notqualified: 'nobid' };
const fromKey = k => SUBS.includes(k) ? { stage: 'bid', bidSub: k } : { stage: k, bidSub: '' };

function migrate(l) {
  if (!MAIN.includes(l.stage)) {
    if (l.stage) l.legacyStage = l.legacyStage || l.stage;
    let k;
    if (l.bidStatus === 'review' || l.bidStatus === 'nobid') k = l.bidStatus;
    else if (l.bidStatus === 'bid') k = l.bidSub === 'lost' ? 'closed' : (l.bidSub || 'progress');
    else k = OLD_MAP[l.stage] || 'review';
    Object.assign(l, fromKey(k));
  }
  if (l.stage === 'bid') { if (l.bidSub === 'lost') l.bidSub = 'closed'; if (!SUBS.includes(l.bidSub)) l.bidSub = 'progress'; }
  else l.bidSub = '';
  delete l.bidStatus; delete l.maxStage;
  return l;
}
const USERS = 'pears:users';

async function redis(cmd) {
  const r = await fetch(DB_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + DB_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

function same(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const normEmail = e => String(e || '').trim().toLowerCase();
const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 120;

function hashPw(pw, salt) {
  return crypto.scryptSync(String(pw), salt, 32).toString('hex');
}

function parseHash(flat) {
  const values = Array.isArray(flat) ? flat.filter((_, i) => i % 2 === 1) : Object.values(flat || {});
  return values.map(v => { try { return JSON.parse(v); } catch (e) { return null; } }).filter(Boolean);
}

async function getUser(email) {
  const raw = await redis(['HGET', USERS, email]);
  if (!raw) return null;
  try { const u = JSON.parse(raw); u.name = canonical(u.name); return u; } catch (e) { return null; }
}

const ownsLead = (l, me) => normEmail(l.assignedTo) === me.email || (!!l.assignedName && l.assignedName === me.name);

function cleanUrl(u) {
  u = String(u || '').trim().slice(0, 1000);
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^[a-z]+:\/*/i, '');
  return u;
}

// Tidy the new fields so bad values never reach the page.
function cleanFields(l) {
  l.projectUrl = cleanUrl(l.projectUrl);
  l.usState = String(l.usState || '').trim().slice(0, 60);
  return migrate(l);
}

const publicUser = u => ({ name: u.name, email: u.email, created: u.created || 0 });

// Returns { role, name, email } or null.
async function whoIs(req) {
  const pw = req.headers['x-crm-password'];
  const email = normEmail(req.headers['x-crm-email']);
  if (!pw) return null;
  if (same(pw, process.env.CRM_PASSWORD)) {
    return { role: 'admin', name: process.env.ADMIN_NAME || 'Admin', email: '' };
  }
  if (!email) return null;
  const u = await getUser(email);
  if (!u || !u.salt || !u.hash) return null;
  if (!same(hashPw(pw, u.salt), u.hash)) return null;
  return { role: 'member', name: u.name, email: u.email };
}

function readBody(req) {
  return typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!DB_URL || !DB_TOKEN) return res.status(500).json({ error: 'Database is not connected yet. Add Upstash Redis in the Storage tab.' });
  if (!process.env.CRM_PASSWORD) return res.status(500).json({ error: 'CRM_PASSWORD is not set in Vercel.' });

  try {
    const me = await whoIs(req);
    if (!me) return res.status(401).json({ error: 'Unauthorized' });
    const isAdmin = me.role === 'admin';
    const forbid = () => res.status(403).json({ error: 'Only the admin can do this.' });

    if (req.method === 'GET') {
      await applyRenames();
      let leads = parseHash(await redis(['HGETALL', LEADS])).map(migrate);
      if (!isAdmin) leads = leads.filter(l => ownsLead(l, me));
      const team = isAdmin
        ? parseHash(await redis(['HGETALL', USERS])).map(publicUser).sort((a, b) => a.name.localeCompare(b.name))
        : [{ name: me.name, email: me.email }];
      const currency = await redis(['GET', 'pears:currency']);
      return res.status(200).json({ me, leads, team, assignees: ASSIGNEES, settings: { currency: currency || 'USD' } });
    }

    if (req.method === 'POST') {
      const body = readBody(req);

      if (body.lead) {
        const l = body.lead;
        if (!l.id || typeof l.id !== 'string' || l.id.length > 64 || !l.name) return res.status(400).json({ error: 'Invalid lead' });
        const oldRaw = await redis(['HGET', LEADS, l.id]);
        let old = null; try { old = oldRaw ? JSON.parse(oldRaw) : null; } catch (e) { old = null; }

        cleanFields(l);
        if (isAdmin) {
          const name = fixName(String(l.assignedName || '').trim());
          const unchanged = old && (old.assignedName || '') === name;
          if (name && !ASSIGNEES.includes(name) && !unchanged) return res.status(400).json({ error: 'Leads can only be assigned to ' + ASSIGNEES.join(', ') + '.' });
          if (name) {
            const users = parseHash(await redis(['HGETALL', USERS]));
            const u = users.find(x => fixName(x.name) === name);
            l.assignedName = name;
            l.assignedTo = u ? u.email : (unchanged ? (old.assignedTo || '') : '');
          } else { l.assignedTo = ''; l.assignedName = ''; }
        } else {
          // A team member may only touch leads that are theirs, and cannot hand them to someone else.
          if (old && !ownsLead(old, me)) return res.status(403).json({ error: 'This lead is not assigned to you.' });
          l.assignedTo = me.email; l.assignedName = me.name;
          if (old) { l.assignedAt = old.assignedAt; l.assignedBy = old.assignedBy; }
          else { l.assignedAt = Date.now(); l.assignedBy = me.name; }
        }

        const text = JSON.stringify(l);
        if (text.length > 100000) return res.status(400).json({ error: 'Lead is too large' });
        await redis(['HSET', LEADS, l.id, text]);
        return res.status(200).json({ ok: true, lead: l });
      }

      if (body.member) {
        if (!isAdmin) return forbid();
        const m = body.member;
        const email = normEmail(m.email);
        const name = fixName(String(m.name || '').trim().slice(0, 80));
        if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
        if (!name) return res.status(400).json({ error: 'Enter the team member\'s name.' });
        const existing = await getUser(email);
        if (!existing && !ASSIGNEES.includes(name)) return res.status(400).json({ error: 'Logins can only be created for ' + ASSIGNEES.join(', ') + '.' });
        const clash = parseHash(await redis(['HGETALL', USERS])).find(x => fixName(x.name) === name && x.email !== email);
        if (clash) return res.status(400).json({ error: name + ' already has a login (' + clash.email + ').' });
        const pw = m.password ? String(m.password) : '';
        if (!existing && pw.length < 6) return res.status(400).json({ error: 'Choose a password of at least 6 characters.' });
        if (pw && pw.length < 6) return res.status(400).json({ error: 'Choose a password of at least 6 characters.' });
        const u = Object.assign({}, existing || { email, created: Date.now() }, { name });
        if (pw) { u.salt = crypto.randomBytes(16).toString('hex'); u.hash = hashPw(pw, u.salt); }
        await redis(['HSET', USERS, email, JSON.stringify(u)]);
        // Link this login to every lead assigned to this name, and keep names in step.
        const leads = parseHash(await redis(['HGETALL', LEADS]))
          .filter(l => normEmail(l.assignedTo) === email || l.assignedName === name);
        for (const l of leads) {
          if (l.assignedTo === email && l.assignedName === name) continue;
          l.assignedTo = email; l.assignedName = name;
          await redis(['HSET', LEADS, l.id, JSON.stringify(l)]);
        }
        return res.status(200).json({ ok: true, member: publicUser(u) });
      }

      if (body.settings && typeof body.settings.currency === 'string') {
        if (!isAdmin) return forbid();
        await redis(['SET', 'pears:currency', body.settings.currency.slice(0, 8)]);
        return res.status(200).json({ ok: true });
      }
      return res.status(400).json({ error: 'Nothing to save' });
    }

    if (req.method === 'DELETE') {
      if (!isAdmin) return forbid();
      const q = req.query || {};
      if (q.member) {
        const email = normEmail(q.member);
        await redis(['HDEL', USERS, email]);
        // Removing a login keeps the leads assigned to the person's name; it only unlinks the email.
        const leads = parseHash(await redis(['HGETALL', LEADS])).filter(l => normEmail(l.assignedTo) === email);
        for (const l of leads) {
          l.assignedTo = '';
          await redis(['HSET', LEADS, l.id, JSON.stringify(l)]);
        }
        return res.status(200).json({ ok: true, unlinked: leads.length });
      }
      const id = q.id;
      if (!id) return res.status(400).json({ error: 'Missing id' });
      await redis(['HDEL', LEADS, String(id)]);
      return res.status(200).json({ ok: true });
    }

    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Server error' });
  }
};
