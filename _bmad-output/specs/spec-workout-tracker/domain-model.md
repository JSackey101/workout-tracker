# Domain model

| Entity | Holds | Notes |
|---|---|---|
| **Plan** | name (A, B), ordered list of plan exercises, optional weekly target | Editable; edits don't rewrite past sessions. |
| **Exercise** | name, type (reps / timed), machine settings/notes (free text + optional key/value e.g. `seat: 4`), default rest seconds | One entity shared by every plan that uses it, so weight history and settings are shared. Editable mid-session. |
| **Plan exercise** | exercise ref, target sets, target reps *or* target seconds, order | Same exercise may appear in both plans. |
| **Session** | plan ref, start time, end time, status (in-progress / finished / abandoned) | Only one in-progress at a time. Finished sessions feed weekly counts. |
| **Set log** | session ref, exercise ref, set #, weight, reps or seconds, done/skipped | Most recent done set per exercise = prefill source for next session. |

## Weekly count

Count of `finished` sessions per plan where start time falls in the current Mon–Sun local week. History view shows past weeks too.

When a plan has a weekly target, show `count / target` (e.g. A: 1/2); otherwise the raw count.

## Backup

Export writes every entity above to one JSON file with a schema version. Import validates the file and replaces local data after confirmation.
