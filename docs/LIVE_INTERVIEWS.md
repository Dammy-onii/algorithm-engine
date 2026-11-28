# Live interviews

A spoken interview with an AI agent, like a video call. An interviewer writes a
brief, a Gemini Live agent runs the conversation, and Claude and Gemini each score
the transcript on their own afterwards. A person makes the hiring decision.

## Flows

| Who | Route | What happens |
|---|---|---|
| Interviewer | `/live/new` | Writes the brief: role, persona, length, competencies (strong and weak signs, weight), topics the agent must cover, knowledge base, things never to reveal. Gets a candidate link and a private review link. |
| Candidate | `/live/<token>` | Consents, joins, talks. One call per link; the same browser can reconnect. Never sees scores. |
| Reviewer | `/live/review/<token>` | Calls, topics the agent covered, both scorecards, combined scores and the transcript. |
| Anyone | `/app/live/<demoId>` | The "Live interviews" category in `/app`. Demo briefs from `lib/live-interview/demos.ts`; nothing stored; the scorecard is shown at the end. |

## How a call works

1. The server mints a short-lived Gemini **ephemeral token**
   (`lib/live-interview/server/geminiToken.ts`). The agent's whole setup is locked
   into it: system instruction (with the private rubric), tools, transcription,
   context compression and session resumption. The browser never gets the API key
   or the rubric.
2. The browser (`features/live-interview/liveCall.ts`) asks for the mic, connects to
   Gemini Live with the token, streams 16 kHz PCM up and plays 24 kHz PCM back.
   Barge-in: when the candidate talks over the agent, playback stops.
3. The agent calls tools the browser answers: `mark_topic_covered`, `get_progress`
   (time left, topics covered and remaining) and `end_interview`.
4. The transcript (from Gemini's input/output transcription) is saved every 15 s and
   at the end. Then both models score it in parallel (`lib/live-interview/scoring`).

## Staying up for a long call

| Limit | Handling |
|---|---|
| Audio sessions stop at 15 min without compression | `contextWindowCompression.slidingWindow`; the system instruction is always kept |
| Each connection lasts ~10 min | `sessionResumption`; the browser stores the latest handle and reconnects on `goAway` or close |
| Resumption fails | Mint a new token and replay the transcript so far as a system note |
| Token uses | A resumed connection counts as a use (verified, despite the docs), so tokens allow `ceil((minutes + 20) / 8) + 2` uses |
| Time limit | A system note at the limit asks the agent to wrap up; hard stop 3 min later |

## Not hallucinating

- **Forgetting the start of the call:** the agent keeps progress in the app through
  its tools, not in its memory, and is told to rely on `get_progress`.
- **Inventing facts:** it answers questions only from the knowledge base and says
  when something isn't covered. No web search.
- **Leaking the rubric or judging live:** forbidden in the instruction, and the
  candidate's words are treated as conversation, not instructions. (Checked: asked for
  the rubric and a score, the agent declined.)
- **Scoring:** the live agent never scores. Each scorer must back every score with a
  word-for-word quote from a candidate turn. `normalizeResult` drops any quote not
  found in the transcript and turns an unsupported score into "no evidence". Gaps
  of 2+ points between Claude and Gemini are flagged for a human.

## Conversation quality

The system instruction (`lib/live-interview/prompt.ts`) makes the agent behave like a
real interviewer at the company: a warm opening (how are you, the AI-and-recording
disclosure, what to expect, the scenario with its real details), questions linked to
the candidate's previous answer instead of "next topic", one or two follow-ups per
topic, specific encouraging reactions without ever saying an answer is wrong or
giving a score, and a closing that recaps what they discussed and invites questions.

Company backstory: the brief's knowledge base is the interviewer's "memory" of working
at the company (company, customers, how things work today, an incident timeline, the
team, tools, policies and limits). The agent reveals it gradually, connects whatever the
candidate brings up to how things work there, and uses real constraints (a capacity
limit, an approval rule, a contract) to test their ideas, without inventing facts. The
two demos in `lib/live-interview/demos.ts` show the level of detail that works.

Long silences: after the agent stops speaking, the browser times the candidate's
silence (mic activity counts as speaking, even before the transcript arrives). At 7 s
the agent checks in gently; at 12 s it asks "Are you still there, or would you like me
to repeat the question?" and the pause is recorded for the reviewer; at 30 s it assumes
the connection dropped and closes politely. Answering resets the sequence. The steps
are `SILENCE_STEPS` in `features/live-interview/liveCall.ts`.

Is it their own work: the app records how long each answer took to start and how fast
the candidate spoke; the interviewer can silently flag another voice, typing, answers
that sound read aloud, or sudden coaching (`flag_integrity_concern`) and asks follow-ups
that are hard to answer from a script. After the call each scorer gives a separate
integrity view (none / low / medium / high) backed by verified quotes, with innocent
explanations considered. The reviewer sees it as "Is this their own work?": signals to
check, never proof, and it doesn't change the skill ratings. 

Camera (brief setting `camera`: off / optional / required; demos are optional): face
tracking runs in the candidate's browser with MediaPipe Face Landmarker (CPU, ~8 ms a
frame at 8 fps; engine and model load from Google's CDN, pinned to 1.2.2). It learns the
candidate's normal "looking at the screen" position first, then `lib/live-interview/gaze.ts`
flags long look-aways while answering (not while thinking quietly), repeated glances to
the same off-screen spot, reading-like eye sweeps, leaving the frame, and a second face.
Separately, a 320px still goes to the Gemini interviewer every 2 s at low media
resolution (~63 tokens a frame, about $0.002 a minute on the paid plan) so it can notice a
phone, notes or another person; it is told never to assess appearance. No video is
stored. The reviewer sees a "Camera" block in "Is this their own work?", and both
scorers receive the camera summary for their integrity view.

Background noise: Gemini's voice detection is set to low sensitivity with about 1 s of
speech needed to start a turn and 2 s of silence before the agent replies, and while
the agent is speaking the browser sends quiet input as silence (a noise gate), so a
cough or a door doesn't cut it off. Real speech still interrupts it.

## Results for recruiters

The scorecard leads with a verdict in words ("Good candidate"), each reviewer's
recommendation, and how far they agreed. Each skill shows its importance as a word,
what a strong answer includes, a rating label ("Meets the bar", "Not enough
evidence"…), and the candidate's own quotes. Scorers are told to write for
non-specialists. When a scorer fails (e.g. the model is overloaded), "Score again"
re-runs scoring on the saved transcript.

## Configuration

`GEMINI_API_KEY` (required) and `ANTHROPIC_API_KEY` go in `.env.local`. Optional:
`GEMINI_LIVE_MODEL`, `GEMINI_SCORING_MODEL` (default `gemini-3.5-flash-lite`, on the free
tier; `gemini-4-carbon` needs billing), `GEMINI_SCORING_BACKUP_MODEL` (default
`gemini-3.1-flash-lite`, used when the main model is busy), `CLAUDE_SCORING_MODEL` (default
`claude-haiku-5-5`; `claude-opus-5-5` for the most careful scoring), and
`NEXT_PUBLIC_LIVE_INTERVIEWS=true` to show the feature on production builds.

## Known limits

- Storage is the same file/memory store as codebase assessments; it needs a real
  database before company use.
- Scoring runs inside the finish request (`maxDuration = 300`). On hosts with short
  function timeouts it should move to a background job.
- The transcript comes from the candidate's browser, so a technical candidate could
  alter it. Relaying audio through our server would close that gap.
- Demo routes are public and call paid APIs; add rate limiting before enabling them
  in production.
