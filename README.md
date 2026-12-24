# MarketMate AI for Restaurants

MarketMate is a restaurant marketing project with two ways to get help. Owners can prepare a campaign brief with a guided assistant or ask a person on the Niro team for help.

## Run the local demo

Use Node.js 22.13 or newer. From this directory, run:

```powershell
npm.cmd start
```

Open http://127.0.0.1:3000. No npm dependencies or API keys are required. The app uses the SQLite module included with Node and stores local records in `data/marketmate.sqlite`.

1. Open the owner demo for The Tiffin Table and send a request using **Ask Niro**.
2. Switch demo role, open the team workspace and send a reply.
3. Switch back to the owner and read the reply. Use **Refresh** to see changes from another browser.

The demo roles are intentionally available to anyone who can access the local app. Real account authentication, staff assignments and tenant isolation are needed before use with actual restaurant data. The demo server binds to loopback. Restarting it preserves request history and clears demo sessions.

In the owner workspace, fill in **Restaurant details** and save. Open a dish to edit its price or availability, or use **Add a dish**. The team workspace displays the saved profile and menu for reference. Existing Day 1 databases upgrade when the server starts, preserving support requests.

Use **Plan a promotion** to describe a goal, add timing, confirm a rupee budget, and optionally choose an available dish. A zero budget means no paid promotion. Try “Bring in more weekday lunch customers. My budget is ₹3,000.” The demo prefills that amount for confirmation. Incomplete briefs resume after a restart and finished briefs appear under **Saved campaign briefs**.

The default provider runs locally without a model or API key. It recognizes explicitly stated rupee budgets in common formats. The provider interface accepts a synchronous or asynchronous `suggestBudget(goal)` method, while the intake controls question order and validates confirmed answers.

Open a saved brief and select **Create campaign draft** to get a proposed offer, two English captions, a call to action, a suggested posting schedule, and a budget proposal. The local generator uses the saved timing and budget and the current restaurant profile and menu. It uses listed prices when a featured dish is available and asks for a review before posting. The proposed paid test uses 60% of the owner’s cap, rounded to whole rupees. A zero budget gives an organic-only plan. Drafts are saved as snapshots. Select **Refresh draft from restaurant details** to update a draft after a profile or menu change.

Open **Design and download poster** in a campaign draft. The poster carries over the restaurant name, featured dish and listed price when applicable, timing, location and public contact. Change the headline or palette, and optionally choose a PNG, JPEG or WebP photo up to 10 MB. Download a 1080 × 1350 PNG. Photos and design edits stay in the open browser preview. For drafts saved before Day 5, use **Refresh draft from restaurant details** to enable poster design.

Under **Owner review**, edit the timing, offer, call to action, captions, or proposed spend. Saving changes creates a new version and keeps the previous approval in **Approval history**. Review the current version, check the confirmation box, and select **Approve this version** to unlock **Copy captions** and **Download captions (.txt)**. Approval records the saved campaign for review and export. Poster headline, palette and photo adjustments made in the poster preview are temporary.

Run `npm.cmd test` to verify the Day 1 database upgrade, profile and menu changes, campaign intake and draft generation, persistence and demo role boundaries.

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

Day 1 uses Node's HTTP server, browser JavaScript and SQLite so the first checkpoint can run on the existing laptop without package downloads. Live publishing, ad spending and video generation are roadmap features. We aim for four or five meaningful Git checkpoints each development day.
