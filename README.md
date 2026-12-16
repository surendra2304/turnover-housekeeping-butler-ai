# Turnover · Butler AI housekeeping exercise

Ten fictional rooms, a phone-friendly board, a Python API and SQLite. Checkout
creates one turnover task; assigning a cleaner and marking it done moves the room
to Ready. Guest messages are always saved before the LLM call. It can only file
extractive tasks for the selected room. Ambiguity or provider errors go to staff.

Run with `python app.py`, open http://localhost:8000, and run the HTTP tests using
`python -m unittest discover -s tests -v`. The Docker build runs the same tests.
Set the server-only `GEMINI_API_KEY` in Render to enable AI guest requests.
`GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`. The demo calls Google’s Gemini API using its OpenAI-compatible request format. Never commit a key. No key means review-only
mode, not simulated AI output on the live site.

The normal URL opens a shared demo board without an account. Private practice is available separately. Free Render instances
can sleep and reset local SQLite data; the app reseeds on the first visit after a
reset. Use made-up guest details only. Production would use authenticated property
access and persistent storage. The booking events API accepts the brief's sample
and ignores duplicates and older event times. Same-time events use first-applied
order in this demo. Arrival priority uses UTC.

AI assistance: OpenAI's assistant helped implement, test, and document this demo.
Model calls in tests are stubbed. Verify the public demo and a real provider call
before claiming either works in the submission.

### Guest messages and shared shifts

The main board is for staff. Open Guest inbox, then Simulate guest message to
stand in for a guest channel. The sample message uses the same room-specific API
as a real integration would. No WhatsApp or customer portal is connected. The
original message stays visible in the inbox and extracted tasks or notes appear
in room details.

### Two phones on one shift

The normal demo URL opens one shared ten-room board, with automatic updates roughly every 9–12 seconds in open tabs. All visitors can edit the shared sample data. Use `/?practice=1` to experiment privately; the private board can be shared with its own invite link. Share links and demo changes use the same ephemeral SQLite storage as the rest of the free demo.

### Design references

This is an independent candidate exercise, not an official Butler AI app. The Today, Rooms and Inbox views are inspired by the action-first [staff mobile app](https://heybutler.io/hotel-mobile-app), [request routing example](https://heybutler.io/blog/guest-request-routing-sla-alerts), and [operations workflow](https://heybutler.io/butler-operations). Turnover uses its own brand, icons, layout and code. Roster workload counts reflect open cleaning tasks, not online presence. Arrivals are based on the demo data, not a connected PMS.
