# Linden House | Butler AI housekeeping exercise

[Live staff board](https://turnover-housekeeping-surendra.onrender.com/) · [Hotel view](https://turnover-housekeeping-surendra.onrender.com/hotel) · [Practice board](https://turnover-housekeeping-surendra.onrender.com/?practice=1)

The phone-first staff board groups ten fictional rooms by **Needs cleaning**, **Occupied**, and **Ready**. The Hotel view is another way to open and manage the same rooms. No login is needed. Use Practice if you want to try the workflow without changing the shared demo.

## Try it

1. Open an occupied room and check the guest out. The room moves to **Needs cleaning** and gets one turnover task.
2. Assign a cleaner, then select **Mark cleaned**. The room moves to **Ready**. To make it occupied again, open it from Ready and select **Check in**.
3. Choose **Log request**, select a room, and enter a sample such as “Can I have extra towels, and please skip cleaning today?” The original is saved immediately and remains available if Gemini is unavailable. Choose your name to claim the request, then mark it complete. Completing a guest request never marks the room clean.
4. The practice queue starts with an **Arrival today** example. Scheduled arrivals sort first within each status group; typing an arrival into a request does not change the booking.

## Run locally

Requires Python 3.12, as used by the Docker build.

```sh
python -m pip install -r requirements.txt
python app.py
```

Open [localhost:8000](http://localhost:8000). Local runs use SQLite by default. Set `GEMINI_API_KEY` in the server environment to enable extraction, and optionally override `GEMINI_MODEL`. Never commit keys or database URLs. The app still saves requests for staff to handle without a model key.

Run `python -m unittest discover -s tests -v`. Automated AI tests use simulated responses. For PostgreSQL tests and migration instructions, see [durable storage](DURABLE_STORAGE.md).

## Engineering note

- **A shared board, not per-device copies.** One backend API stores room state, tasks, and requests. The deployed demo uses PostgreSQL; open screens poll for updates. Practice boards isolate reviewers' changes from the shared board.
- **Turnover and guest service stay separate.** Checkout and cleaning drive room status. Guest work has its own claim and completion flow. The optional `POST /api/booking-events` endpoint accepts booking updates, deduplicates event IDs, and ignores stale events based on when they happened.
- **Save first, classify second.** Gemini extracts tasks or notes in the background. The server checks that extracted phrases come from the original text. If the result is unclear or unavailable, staff can read and claim the original without a separate reviewer. The model never decides room status.
- **Scope and AI use.** This is a fictional demo, not a live hotel or booking integration. A production rollout would need staff authentication, a guest messaging channel, and operational monitoring. AI assistance helped implement and revise the app, generate hotel visuals, and prepare and run tests.
