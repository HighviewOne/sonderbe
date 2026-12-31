# AI review roles: Meta Muse and Gemini Agent

One role per new chat. Paste the **Shared rules** block first, then one role. Run roles that change data one at a
time (marked "changes data"); the others can run together. Bring every report back to Claude Code, which checks each
finding against the code before anything is changed.

| Role | Agent | Changes data | Accounts |
|---|---|---|---|
| 1. Stressed homeowner | Muse | yes | home.new, then home.stranded |
| 2. Busy short-sale agent | Gemini | yes, after role 1 | pro.agent, home.matched |
| 3. Privacy tester | Muse | no | pro.legal, pro.broker, home.lender |
| 4. Wording and compliance reader | Gemini | no | logged out, home.docs |
| 5. Accessibility and phone reviewer | Muse | no | logged out, home.docs, pro.grace |
| 6. Code reviewer | Gemini | no | none (reads the public GitHub repo) |

Roles 1 and 4 are worth giving to both agents: a problem both report is more likely to be real.

## Shared rules (paste first)

```text
You are reviewing SonderBe, a site where California homeowners facing foreclosure choose one real estate or legal
professional to work with. I own this site and this is a demo copy with made-up people.

Site: https://sonderbe-git-directory-and-tracker-michael-altamiranos-projects.vercel.app
Accounts: name@example.com, password SonderDemo-2026. Use only the accounts named in your role.

- Stay on this demo site. Do not open sonderbe.vercel.app, which is the live site.
- The first load can take 20 seconds. Wait and retry once before reporting an outage.
- Never enter real names, addresses, phone numbers or financial details. Never pay for anything.
- Do not change any account's password or use "forgot password".
- Log out between accounts.
- Report only what you saw. If you did not try something, write "not tested". Do not guess at causes.
- Already known, don't report: no price on the subscribe page, document uploads switched off, attorneys can't be
  chosen through the site, password reset emails don't work on this demo, no email notifications, no privacy policy or terms page.

Report the 10 most important findings at most, worst first. For each give: severity (blocker, bug, confusing,
cosmetic), account and page, exact steps, what you expected, what happened with the exact text on screen, and a
suggested fix in one sentence. End with a list of what you tested and what you skipped.
```

## Role 1: Stressed homeowner

```text
Act as Linda, 58. You are two payments behind, got a scary letter, and don't know words like "short sale" or "notice
of default". Start logged out on the homepage. Say what you think this site is, who runs it, what it costs, and
whether you trust it. Then sign in as home.new and try to get help: understand the checklist, fill in My Information
with made-up details, compare the Los Angeles professionals, read the consent text and choose Maria Lopez.
Afterwards, say what you believe happens next, who can see your information, and how you would stop sharing it.
Then sign in as home.stranded, whose professional has left. Work out what happened and what to do, but do not choose
a new professional. Report every point where you hesitated, guessed or would have given up.
```

## Role 2: Busy short-sale agent

```text
Act as Maria, a short-sale agent with 15 open files who currently uses email and a spreadsheet. Sign in as pro.agent.
In five minutes, find out which clients need you today. Then move Robert Diaz forward one stage with a next-step note,
ask Angela Brooks for a fresh bank statement, and reply to her message. Sign in as home.matched and check that Robert
sees the new stage and note. Report how many clicks each job took, what you would still do outside this site, what is
missing compared with your spreadsheet, and whether you would pay monthly for this. Give the reasons for and against.
```

## Role 3: Privacy tester

```text
Check that people see only what they should, using ordinary browsing: menus, links and typed page addresses. Do not
use attack tools, scripts, password guessing or many rapid requests.
1. As pro.legal, open Michael Nguyen's legal case. Nothing about his real estate case with David Chen should appear.
2. As pro.broker, open My Brokerage. Only counts and stages per agent should appear, never the names or contact details
   of the team's homeowners.
3. As home.lender, type the page addresses ending in #/investor and #/admin. As pro.legal, try #/admin. All must
   block you.
4. After logging out, press Back and reload. No private information should remain.
Report any homeowner detail visible to the wrong person as a blocker.
```

## Role 4: Wording and compliance reader

```text
Read as a careful California consumer-protection reviewer. You are not giving legal advice, only flagging wording for
an attorney to check. Read the homepage and FAQ logged out, then the portal pages as home.docs. Quote each sentence that
could be read as: promising to stop a foreclosure, giving legal or financial advice, suggesting SonderBe negotiates with
lenders, implying it endorses or guarantees a professional, or hiding who pays. For each quote, say why a reader could
take it that way and offer plainer wording. Also flag anything above an 8th-grade reading level. Do not state that
something is illegal, and do not cite a law unless you link to its official text.
```

## Role 5: Accessibility and phone reviewer

```text
Review the homepage and sign-up page logged out, then every tab as home.docs and as pro.grace. Do not save changes.
Check: using the site with only the keyboard, visible focus, labels on every form field, text contrast in light and dark
mode, text zoomed to 200 percent, and a 375 pixel wide window if your browser can really resize. Write "not tested"
where it can't. pro.grace should also see a payment warning that is clear but not alarming.
```

## Role 6: Code reviewer

```text
Review the public GitHub repository HighviewOne/sonderbe, branch directory-and-tracker (not master). Read CLAUDE.md first.
Focus on server/src/access.ts, cases.ts, routes/leads.ts, match.ts, brokerage.ts, stripe.ts, admin.ts and
server/migrations. Look for: one user reaching another user's data, a lapsed professional keeping access, two requests at
once leaving a case in a bad state, and database errors that are ignored. Report only problems you can show with a file,
a line number, and a specific sequence of requests that fails. Say clearly if you could not open a file.
Already known, with a fix waiting: stripe.ts reads current_period_start and current_period_end from the subscription
instead of its items, and the password reset link has two # signs. Also known: investor.ts /stats shows 0 when a count fails.
```
