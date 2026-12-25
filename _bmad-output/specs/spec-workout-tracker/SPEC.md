---
id: SPEC-workout-tracker
companions:
  - domain-model.md
sources: []
---

> **Canonical contract.** This SPEC and the files in `companions:` are the complete, preservation-validated contract for what to build, test, and validate.

# Workout Tracker

## Why

Vision + pain: one person alternates between two gym plans (A and B) and needs one phone tool that remembers the current weight and machine settings for every exercise, guides the session as a checklist with rest timing, and shows how often each plan was done this week. Today that information lives in memory or scattered notes, which costs time and consistency at the gym.

## Capabilities

- **CAP-1**
  - **intent:** User can create and edit plans (A and B), each an ordered list of exercises with target sets, target reps and current weight.
  - **success:** User builds plan A and plan B in-app; after closing and reopening the app both plans are intact and in the same order.
- **CAP-2**
  - **intent:** User can record machine settings and notes per exercise (seat height, pin position, grip, etc.) and see them during a session.
  - **success:** Setting entered for an exercise appears on that exercise's checklist item in the next session without re-entry.
- **CAP-3**
  - **intent:** User can start a session from a plan and work through it as a checklist, marking each set done or skipped.
  - **success:** Starting plan A shows every exercise × set as checkable items; a progress indicator reflects done count; user can finish the session.
- **CAP-4**
  - **intent:** Each set's weight and reps prefill from the last logged session for that exercise and can be changed on the spot.
  - **success:** Logging 50 kg for an exercise, then starting the next session, shows 50 kg prefilled; editing to 52.5 kg is saved to that set and becomes the next prefill.
- **CAP-5**
  - **intent:** A rest timer counts down after a set is marked done and signals when rest is over.
  - **success:** Ticking a set starts the exercise's rest countdown (default 90 s, adjustable); at zero the phone vibrates and/or plays a sound; timer can be skipped or extended.
- **CAP-6**
  - **intent:** A stopwatch shows elapsed time for the whole session.
  - **success:** Elapsed time is visible throughout the session, keeps correct time after screen lock, and the final duration is saved with the session.
- **CAP-7**
  - **intent:** User can review past sessions: date, plan, duration, and per-set weight/reps.
  - **success:** History lists finished sessions newest first; opening one shows all logged sets exactly as recorded.
- **CAP-8**
  - **intent:** User can see how many times each plan was completed this week (and in past weeks).
  - **success:** After finishing A twice and B once in a Mon–Sun week, home screen shows A: 2, B: 1; counts reset to 0 the following Monday while history keeps prior weeks.

- **CAP-9**
  - **intent:** An exercise can be timed (target duration instead of reps, from seconds up to long cardio like `20m`) and counts down.
  - **success:** A 60 s plank item shows a start button; countdown signals at zero and marks the set done; actual seconds are logged.
- **CAP-10**
  - **intent:** User can optionally set a weekly target per plan and see progress against it.
  - **success:** With A target 2, after one A session the home screen shows A: 1/2; a plan with no target shows the raw count only.
- **CAP-11**
  - **intent:** User can export all data to a file and import it back as a backup.
  - **success:** Export, clear browser data, import → plans, settings, history and weekly counts are identical to before.
- **CAP-12**
  - **intent:** User can choose the app's accent colour from presets or a custom colour, with a default to reset to.
  - **success:** Picking a preset or custom colour recolours buttons, progress and timers immediately and persists across reloads; text on accent stays legible; "Lime" restores the default.
- **CAP-13**
  - **intent:** The rest timer and timed sets run on a full-screen timer page with a large countdown, what's up next, pause, ±15 s and skip/done; it can be minimised to a bar.
  - **success:** Ticking a set opens the timer page; pausing freezes the countdown; +15 s extends it; at zero it alerts and returns to the workout; turning the setting off keeps the small bar only.
- **CAP-14**
  - **intent:** On Android, a running timer shows as a live countdown notification, and its end alerts by notification and vibration whether the app is open, backgrounded or the phone is locked.
  - **success:** Starting a rest shows a counting-down notification on the lock screen; at zero a "Rest over" notification arrives on time with vibration; pausing or skipping clears the pending alert.
- **CAP-15**
  - **intent:** User can add a one-off exercise to a workout in progress without changing the plan, optionally adding it to the plan.
  - **success:** An added exercise appears marked "extra", is logged in that workout's history, starts from its last weights, and the plan is unchanged unless "also add to plan" was ticked.
- **CAP-16**
  - **intent:** User can run a freestyle workout not based on any plan.
  - **success:** A freestyle workout starts empty, exercises are added as you go, and it is counted as Freestyle without changing Plan A/B counts.

## Constraints

- Phone web app, installable to the home screen; no app store.
- Also packaged as a sideloaded Android app from the same codebase. There, timers that end while it is backgrounded or the phone is locked alert by exact system notification. No Play Store.
- Fully offline: no account, no server; all data stored on the device.
- Single user.
- Usable one-handed mid-workout: large tap targets, minimal typing during a session.
- An in-progress session survives screen lock, reload or app switch without losing checked sets or timer state.
- Timers derive from timestamps, not tick counting, so background throttling cannot drift them.

## Non-goals

- Multi-user, social or sharing features.
- Cloud sync or multi-device.
- Automatic progression / weight-increase suggestions.
- Exercise library, form videos, or calorie/nutrition tracking.

## Success signal

- User completes a real gym session with plan A on their phone, offline, using only the app: every set ticked, rest timer alerting between sets, weights prefilled from last time. The home screen afterwards shows the week's A count incremented.

## Assumptions

- Week = Monday–Sunday, local time.
- A session counts as completed when the user finishes it, even with skipped sets (skips recorded).
- Plan contents not supplied; user enters exercises in-app. Exactly two plans in use, but the model allows more.
- Default rest 90 s, adjustable per exercise.
- An exercise used in both plans shares one weight history and one set of machine settings.
