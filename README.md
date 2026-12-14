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

Each visitor gets a separate demo board, without an account. Free Render instances
can sleep and reset local SQLite data; the app reseeds on the first visit after a
reset. Use made-up guest details only. Production would use authenticated property
access and persistent storage. The booking events API accepts the brief's sample
and ignores duplicates and older event times. Same-time events use first-applied
order in this demo. Arrival priority uses UTC.

AI assistance: OpenAI's assistant helped implement, test, and document this demo.
Model calls in tests are stubbed. Verify the public demo and a real provider call
before claiming either works in the submission.

### Two phones on one shift

Choose **Share shift** and open the same link on the other phone. Both devices see the same ten demo rooms and refresh while the tab is open. Anyone with the link can edit that shift. Unrelated visits keep private practice boards. Share links and demo changes use the same ephemeral SQLite storage as the rest of the free demo.
