# Screen captures for the activity signs (claude 2.1.357, 2026-12-23)

Real claude in a 54x43 pty against a local fake API. No real conversation, no real API. The working
folder is written as `/tmp/demo`. One line each: `[ms since Enter, pty text]`; what claude drew
before Enter has ms 0. Read by `../../activity.invariant.test.ts`.

| File                | What it shows                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `stream.jsonl`      | a reply streams text for 30 s, then ends                                                                           |
| `stall-mid.jsonl`   | a reply streams for 8 s, then the API sends nothing; claude shows its waiting notice from about 53 s (cut at 60 s) |
| `stall-start.jsonl` | the API never answers; the spinner and its timer keep running (cut at 60 s)                                        |
| `tool.jsonl`        | one Bash call, `sleep 60`; the tool bullet blinks and the timers count (cut at 62 s)                               |
| `think.jsonl`       | 30 s of thinking with a rising token count, then a short answer                                                    |
