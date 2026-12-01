# MarketMate AI for Restaurants

MarketMate is a restaurant marketing project with two ways to get help. The owner will be able to draft a promotion with a campaign assistant, or ask a person on the Niro team for help.

## Run Day 1

Use Node.js 22.13 or newer. From this directory, run:

```powershell
npm.cmd start
```

Open http://127.0.0.1:3000. No npm dependencies or API keys are required. The app uses the SQLite module included with Node and stores local records in `data/marketmate.sqlite`.

1. Open the owner demo for The Tiffin Table and send a request using **Ask Niro**.
2. Switch demo role, open the team workspace and send a reply.
3. Switch back to the owner and read the reply. Use **Refresh** to see changes from another browser.

The demo roles are intentionally available to anyone who can access the local app. Real account authentication, staff assignments and tenant isolation are needed before use with actual restaurant data. The demo server binds to loopback. Restarting it preserves request history and clears demo sessions.

Run `npm.cmd test` to verify the HTTP flow, persistence and role boundaries.

## Ten development sessions

| Day | Target |
| --- | --- |
| 1 | Local workspace, fictional restaurant, owner and staff demos, initial Niro handoff |
| 2 | Editable restaurant profile and menu |
| 3 | Campaign intake questions and a model provider interface |
| 4 | Structured campaign draft with verified facts and proposed budget |
| 5 | Branded poster preview and download |
| 6 | Owner edits, approval history and caption export |
| 7 | Operator campaign assistance and support workflow improvements |
| 8 | End-to-end, mobile and accessibility verification |
| 9 | Guided demo and architecture notes |
| 10 | Release checks and interview walkthrough |

Day 1 uses Node's HTTP server, browser JavaScript and SQLite so the first checkpoint can run on the existing laptop without package downloads. Live publishing, ad spending and video generation are roadmap features. Each verified development checkpoint gets a Git commit and can be pushed once a remote is configured.
