<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-ensemble/public/brand/logo-white.svg">
    <img src="assets/logo-ensemble/public/brand/logo-black.svg" width="300" alt="Ensemble">
  </picture>
</p>

<h1 align="center">One workspace for people and AI agents</h1>

<p align="center">
  Built for the Grok Build Hackathon · Vienna · December 2026
</p>

**A restaurant asks for menu pre-orders. Did the team agree to build them?**

Ensemble puts the customer’s messages, the original quote and the team’s decisions next to the work. Assign a ticket to a teammate or an agent, answer the question holding it up, and check the cost before anyone makes a promise to the customer.

[![Bistro Wien in the pixel office. Bruno is waiting for a decision on ticket BIS-4.](docs/screenshots/office.png)](docs/screenshots/office.png)

[Run locally](#run-locally) · [Start your own project](#start-your-own-project) · [Take the tour](#a-two-minute-tour-of-bistro-wien) · [Try voice commands](#try-voice-commands) · [See all screenshots](docs/screenshots/)

## A two-minute tour of Bistro Wien

Select **EN** on the sign-in screen. Use `alex.morgan@example.com` and any dummy password, then open **Bistro Wien**. The project is an online reservation system for a restaurant in Vienna. The sample tickets and customer messages are in German.

### 1. Find the decision that’s blocking the team

Open **Board → Kanban**. On the left, Bruno, the Backend agent, is waiting for an answer. Find **BIS-4** in **In progress** and read the **Questions** panel on the right.

![Bistro Wien Kanban board with the four agents, ticket BIS-4 in progress and Bruno’s question about counting children.](docs/screenshots/board.png)

Twelve adults and one child want a table. Should they send a request or call the restaurant?

The [booking rule](frontend/src/demo/bistro-wien/buchungsregel.md) sets the thresholds but leaves one question open. Do children count?

| Party size | What the guest sees |
| --- | --- |
| 1–6 | Book directly |
| 7–12 | Send a reservation request |
| 13 or more | Call the restaurant |

Open **Second Brain → Overview**. You can read the rule, follow its sources and answer Bruno’s question on the same screen.

![Second Brain shows the booking thresholds and source links alongside Bruno’s question and a pending customer request.](docs/screenshots/overview.png)

Switch to **Second Brain → Graph**. Follow **Reservierungs-Widget → Buchungsregel** to see how the widget applies the booking rule. The three arrows below the rule show what happens for each party size. Select **Buchungsregel** to read the underlying Markdown and see its link to the kickoff meeting.

![Knowledge graph connecting the kickoff meeting, reservation widget and booking rule to the three guest-count outcomes.](docs/screenshots/graph.png)

Return to **Overview**. Under **Choose an answer**, select **Ja, alle Gäste zählen** (yes, everyone counts). That makes thirteen, so the family should see the restaurant’s phone number. Bruno resumes work, and the answer moves into the confirmed decisions with your name and the time.

### 2. Check what the quote covers

Open **Customer → Menü-Vorbestellung ergänzen?** (add menu pre-orders?). The customer asked for pre-orders in Slack. The kitchen clarified in Teams that it needs a nightly count for each menu. In Outlook, the customer asked about cost and timing.

The [original quote](frontend/src/demo/bistro-wien/angebot.md) excludes pre-orders. The PM agent’s draft proposes two extra person-days after launch, keeping the launch date intact. That adds **€1,800 net** to the €5,400 quote, bringing the proposed total to **€7,200 net**.

![The customer view compares the quote with three messages and shows the draft reply awaiting scope and cost checks.](docs/screenshots/customer.png)

After reviewing the scope and price, select **Scope checked** and **Cost checked** to enable **Copy draft**. A person sends the reply in the original channel. **Mark as sent** records that step in Ensemble without sending a message.

### 3. Follow the handoff

Open **Board → Orchestrator**. The [Diagram](docs/screenshots/orchestrator.png) shows how the PM, Frontend, Backend and QA agents hand off work. Switch to **Office** to see the same team at their desks. Drag a ticket onto an agent or take it yourself.

When a ticket reaches **Approval**, choose **Approve** or **Request fix**. Open **Log** to see who made the decision and when.

## Start your own project

Follow one requirement from the brief to the board. Lotus Yoga Studio has 15 places in each class. The 16th person should join a waiting list.

### 1. Create the project and save the rule

Select **EN** and sign in with `alex.morgan@example.com` and any dummy password. If you already have a project open, click the Ensemble logo to return to the project list. Choose **Create new project**.

In **Project & knowledge**, only the project name is required. To reproduce the example, enter the following details.

| Field | Example |
| --- | --- |
| Project name | Lotus Class Booking |
| Customer | Lotus Yoga Studio |
| Description | Let members book a class online. When all 15 spots are taken, show a waiting list. |
| Describe it yourself | Members pay at the studio. The 16th person joins the waiting list. |

Click **Add as note** to save the rule. You can also add Markdown documents via **Upload files**. The MCP connectors use sample data. Click **Next**.

| Project list | Saved note in the brief |
| --- | --- |
| [![Project list with the Create new project card.](docs/screenshots/projects.png)](docs/screenshots/projects.png) | [![Lotus project details and the saved waiting list rule.](docs/screenshots/brief.png)](docs/screenshots/brief.png) |

### 2. Choose the team and plan the work

In **Agent team**, keep one agent each for PM, Frontend, Backend and QA. You can change their names and avatars. Click **Next**.

In **Planning**, review the seven suggested tickets, their priorities and dependencies. Add a test for the rule you just saved.

1. Under **Add ticket manually**, enter `Test the waiting list with 15 and 16 bookings`.
2. Set **Role** to **QA** and **Priority** to **high**, then click **Add**. The new ticket appears as **LOT-8**.
3. Keep **Assign to agents automatically** selected to match tickets to agents by role. Click **Start project**.

| Agent team | Plan with the new QA ticket |
| --- | --- |
| [![The four agents and their roles.](docs/screenshots/team.png)](docs/screenshots/team.png) | [![Planning with LOT-8 added manually and automatic assignment enabled.](docs/screenshots/planning.png)](docs/screenshots/planning.png) |

### 3. Check the board and trace the requirement

Open **Board → Kanban**. Scroll to the bottom of **Backlog** to find **LOT-8** assigned to Quinn, the QA agent. The expected result is a confirmed place for booking 15 and a waiting list entry for booking 16.

Open **Second Brain → Graph**. The arrows show which studio commissioned the project. Select the note beginning **Members pay at the studio** to read the original rule. **OKF export** downloads the wiki and its source files.

| First board | Project knowledge |
| --- | --- |
| [![All eight backlog tickets, with LOT-8 assigned to Quinn.](docs/screenshots/first-board.png)](docs/screenshots/first-board.png) | [![The Lotus project and customer connected by labeled arrows, with the original note alongside them.](docs/screenshots/lotus-graph.png)](docs/screenshots/lotus-graph.png) |

To discuss the implementation with a teammate, open **Preview** and leave a comment on the [sample frontend](docs/screenshots/preview.png) or [backend flow](docs/screenshots/backend.png). To return later, reopen the project from the project list in the same browser profile.

## Try voice commands

With [Mazed Percept and LiveKit configured](docs/F08-mazed-percept.md), click **Mit PM sprechen** on the board, allow microphone access and wait for the PM agent to listen. Speak in English.

> Create a high-priority ticket called “Check the lunch menu colors” and assign it to the frontend agent.

Once the card appears, change the assignment with a follow-up command.

> Change the priority of that same ticket to low and assign it to me.

The same card changes hands. Voice commands can change the local board. They cannot approve work, merge code, delete tickets or send customer messages.

## What works in the hackathon build

| Area | Current behavior |
| --- | --- |
| Shared live | People in the same project see presence, active tabs, preview cursors and comments over WebSocket. |
| Saved in this browser | Tickets, answers, project knowledge, approvals and the activity log stay in local storage. |
| Simulated | Developer activity, QA handoffs, MCP imports, preview content, sample conversations and PM reply drafts use demo data or local logic. |
| Optional voice agent | Mazed Percept and LiveKit process speech and selected board context. The agent can edit tickets on the local board. |

**Our next milestone** is a two-laptop handoff where one teammate starts a change and another answers the question and approves the result. Both should see the same decision history.

## Run locally

Use Node.js 22.13 or later and npm. From the repository root, install dependencies once.

```sh
npm run install:all
```

Start the two services in separate terminals.

| Terminal | Command | Local address |
| --- | --- | --- |
| Backend | `npm run dev:backend` | [Health check](http://localhost:8787/health) |
| Frontend | `npm run dev:frontend` | [Open Ensemble](http://localhost:5173) |

To try live collaboration, open a second browser profile, sign in with a different demo email and open **Bistro Wien → Preview** in both windows. Move the cursor or post a comment. The basic demo works without voice credentials.

<details>
<summary>Configuration, checks and deployment</summary>

| Variable | Service | Default |
| --- | --- | --- |
| `PORT` | Backend | `8787` |
| `MAX_USERS_PER_ROOM` | Backend | `5` |
| `STATIC_DIR` | Backend | `public` |
| `VITE_WS_URL` | Frontend | `/ws` on the current host |

Run `npm run typecheck` to check both services. With the development servers running and Playwright Chromium installed, run `npm run e2e --prefix frontend` for the browser tests.

The [AWS build](buildspec.yml) packages the frontend and Node.js server together for Elastic Beanstalk. Run `npm run bundle:eb` to create `dist/ensemble-eb.zip` locally. Keep a single server instance because WebSocket rooms live in memory. See the [deployment guide](deploy/elasticbeanstalk/SETUP.md) for the pipeline and HTTPS setup.

</details>
