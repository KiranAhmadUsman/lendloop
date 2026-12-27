# LendLoop

Borrow what you need. Lend what you don't.

A small tool-lending board for neighbours. People list tools, ask to borrow them for a range of dates, and get notifications and overdue reminders through n8n.

**Stack:** Next.js 16 (App Router), Clerk, Convex, n8n, TypeScript, Tailwind CSS.

- [Local setup](#local-setup)
- [Environment variables](#environment-variables)
- [Architecture](#architecture)
- [Reliability](#reliability)
- [Security](#security)
- [Data minimisation](#data-minimisation)
- [What I would change for production](#what-i-would-change-for-production)

## Local setup

You need Node.js 22.12 or newer, Docker, and a free [Clerk](https://clerk.com) account. Convex can run on your own computer, so it needs no account.

**1. Install**

```bash
npm install
cp .env.example .env.local
```

**2. Set up Clerk**

1. Create an application in the Clerk dashboard and copy its two API keys into `.env.local`.
2. Under **JWT templates**, create a template named exactly `convex` with these claims:

   ```json
   { "aud": "convex", "name": "{{user.full_name}}" }
   ```

3. Copy the template's **Issuer** URL for the next step.

**3. Start Convex** and leave it running:

```bash
npx convex dev
```

The first run stops at a missing `CLERK_JWT_ISSUER_DOMAIN`. Set it in a second terminal, and Convex carries on:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
```

**4. Start n8n**

```bash
npm run n8n:secrets
npm run n8n
```

The first command creates the shared secrets and gives them to both sides. The second starts n8n with all workflows and credentials loaded, plus Mailpit, a local inbox that catches every email.

**5. Start the app**

```bash
npm run dev
```

| Address | What it is |
| --- | --- |
| http://localhost:3000 | LendLoop |
| http://localhost:8025 | Mailpit, where the emails arrive |
| http://localhost:5678 | n8n (asks you to create a local login) |

**Optional**

```bash
npx convex run sample:add
```

adds a few example tools from made-up neighbours. They cannot sign in, so use two accounts to try approving a request.

To make yourself an admin, sign in once, find your id with `npx convex data users`, then run:

```bash
npx convex run users:setRole '{"userId":"<id>","role":"admin"}'
```

To see a reminder without waiting for 09:00, open **LendLoop: overdue reminders** in n8n and choose **Execute workflow**. It only finds approved loans whose end date has passed.

**Checks**

```bash
npm test
npm run lint
npx tsc --noEmit
```

## Environment variables

No secret is in the code or in the exported workflows. The workflows refer to n8n credentials by id only.

| Variable | Where it lives | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk, safe to expose |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk, **secret** |
| `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL` | `.env.local` | Written by `npx convex dev` |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | Whose sign-in tokens Convex accepts |
| `N8N_WEBHOOK_URL` | Convex | Where loan updates go |
| `CONVEX_TO_N8N_SECRET` | Convex, `n8n/.env` | Signs loan updates, **secret** |
| `N8N_TO_CONVEX_SECRET` | Convex, `n8n/.env` | Signs calls from n8n, **secret** |
| `N8N_ENCRYPTION_KEY` | `n8n/.env` | Encrypts n8n's credentials, **secret** |
| `TIMEZONE` | `n8n/.env`, optional | Time zone of the 09:00 reminders, UTC by default |

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>Next.js + Clerk] -- "queries and mutations<br/>with a Clerk token" --> C[(Convex<br/>data, rules, queue)]
  C -- "signed webhook" --> N[n8n]
  N -- "signed calls:<br/>overdue, claim, complete, error" --> C
  N --> M[Email<br/>Mailpit locally]
```

| Folder | Contents |
| --- | --- |
| `convex/` | Tables, access rules, notification queue and the HTTP endpoints for n8n |
| `src/` | Pages and components |
| `n8n/` | Docker Compose file, import script and the exported workflows |

### The n8n workflows

| File | What it does |
| --- | --- |
| `loan-updates.json` | Webhook. Checks the signature, writes the message and sends it |
| `overdue-reminders.json` | Daily. Fetches overdue loans and starts one run per reminder |
| `send-message.json` | Shared by both: claim, email, record as sent |
| `call-convex.json` | Signs a request to Convex and retries it |
| `errors.json` | Runs when another workflow fails. Emails the admin and reports to Convex |

### Life of a notification

1. A loan changes. The same database transaction adds a `notifications` row and schedules its delivery, so neither can exist without the other.
2. Convex calls the n8n webhook.
3. n8n asks Convex to **claim** the message. Only one run is told to send it.
4. n8n sends the email and tells Convex it is **complete**.
5. The loan shows "Notification sent just now".

### Choices the brief left open

- A loan lasts up to 30 days, and approved loans of one tool cannot overlap.
- Only the owner can mark a loan as returned. An overdue tool stays unavailable until then.
- Removing a listing declines its open requests and keeps past loans.

## Reliability

- **Retries.** Convex tries the webhook six times over about two and a half hours. Inside n8n, calls to Convex and emails are tried three times.
- **No duplicates.** Every message has a unique key, such as `overdue:<loan>:<day>`. Claiming and completing can be repeated safely, so a retry never adds a second row or a second reminder.
- **One failure stays small.** Each reminder is its own n8n run, so one bad email does not stop the others.
- **Nothing fails silently.** Failed runs email the admin and appear under **Automation problems** on the admin page, where loan updates can be sent again. The alert email does not depend on Convex, so it still arrives if Convex is down. A check every 15 minutes also catches runs that stopped without reporting.
- **n8n is optional.** If it is down, people can still lend and borrow.

**Known limit:** if n8n sends an email but crashes before recording it, the message is marked failed although it arrived. Sending it again then creates a duplicate. I chose a rare duplicate over a lost message.

## Security

- **Rules live next to the data.** Every protected Convex function checks the user's identity, role and ownership itself. Hiding a button in the UI is only for tidiness.
- **Identity comes from the token.** The browser never says who it is or which role it has. New users are never admins, and only an internal function can change a role.
- **Both directions are signed** with HMAC-SHA256 over a timestamp and the exact body. Messages older than five minutes are refused. Calls to Convex also sign the method and path, so a signature works for one endpoint only.
- **Each direction has its own secret,** so a leak on one side does not let anyone forge the other.
- **Endpoints stay closed by default.** Without a configured secret, the Convex endpoints refuse every call.
- **n8n is reachable from this computer only.** The secrets are handed to a one-time setup container and stored encrypted in n8n.

`convex/rules.test.ts` covers the access rules. `convex/automation.test.ts` covers signatures, retries, duplicates and failures.

## Data minimisation

- The public page receives tool names and categories only. Owners and descriptions are never sent, not just hidden.
- LendLoop stores a name and an account id per person. It does not store email addresses.
- n8n receives only the recipient's name, the tool's name, the dates and the status. The description and the other person's name are left out.
- n8n deletes finished runs after three days.

## What I would change for production

- **Real emails.** Use an email provider and look up the address in Clerk at the moment of sending, so it is still not stored in Convex. Let people choose which emails they get.
- **Hosting.** Use production Clerk and Convex deployments. Run n8n over HTTPS with Postgres, backups and a login for each person.
- **Exact deduplication.** Pass the message key to the email provider as an idempotency key, which closes the known limit above.
- **Abuse.** Add rate limits on listing tools and sending requests.
- **Secrets.** Keep them in a secrets manager and rotate them. Accept the old and new secret for a short time during a change.
- **Monitoring.** Watch from outside that the daily run took place. Today, if n8n is off at 09:00, that day's reminders are skipped.
- **Privacy.** Add account deletion and a time limit for old loans. Keep an audit log of admin actions.
- **Scale.** The overdue endpoint returns up to 200 loans per run and would need paging.
- **Tests.** Add browser tests for sign-in and borrowing, and run every check in CI.
