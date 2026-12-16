# Linden House · Butler AI housekeeping exercise

One phone-first page. Ten fictional rooms grouped by Dirty, Occupied, and Ready.
Tap a room to check out a guest, assign a cleaner, or finish cleaning. Checkout
creates one cleaning task; finishing it moves the room to Ready.

Use **Guest request** to type a fictional guest message. The server saves the
original first, then asks Gemini to extract tasks or notes for that room.
Staff review unclear messages and provider failures in the same page. There is
no guest portal, live property integration, or login in this exercise.

Run `python app.py`; open http://localhost:8000. Run
`python -m unittest discover -s tests -v` for the API checks. Configure
`GEMINI_API_KEY` and optionally `GEMINI_MODEL` on the server. Never commit a key.
Model calls in automated tests are simulated. A live provider check is separate.

The normal URL is one shared sample board. Updates appear in open tabs on the
next poll. `/?practice=1` is an isolated demo board. Free Render instances can
reset local SQLite on restart; a real hotel would need authenticated access
and durable storage. The booking API deduplicates event IDs and ignores events
older than, or equal in time to, the latest applied event for a room.
Rooms with arrivals today sort first within each status.

AI assistance: OpenAI's assistant helped implement, test, and document the demo.
