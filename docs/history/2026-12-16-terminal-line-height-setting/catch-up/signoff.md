# Sign-off: epic 1 2026-12-16-terminal-line-height-setting, repo /home/jnaranjo/personal/github/claude-watcher/claude-watcher, round 3, head eee983da9760

- [x] accept [ ] send back | R1 | Built as UI: no (your pick a): the new row copies the terminal font size slider; no new look work, since the only approved look is the phone app's. | note:
- [x] accept [ ] send back | R2 | Range 1.0 to 2.0, steps of 0.1, default 1.0 (today's look). A stored value outside the range fails closed, like the font size. | note:
- [x] accept [ ] send back | R3 | The new row pushed SettingsPanel over its CRAP pin. Both sliders now use one RangeRow component, and the pin went down from 46 to 45 instead of up. | note:
- [x] accept [ ] send back | R4 | The driven app showed the two sliders 3 px out of line. The readout now has one fixed minimum width (5ch), and the class is renamed fontSizeValue to rangeValue. | note:
- [x] accept [ ] send back | Q1 | A taller row means fewer rows. Each change re-fits and resizes the pty, so claude redraws. Is it fine that dragging the slider over an open busy session resizes it at every step? | note:
- [x] accept [ ] send back | Q2 | The phone terminal ignores this setting (non-goal). When the phone owns the pty size, does a desktop line height change still look right on the desktop pane? | note:
- [x] accept [ ] send back | Q3 | Five existing tests got one line each for the new field (you accepted them). Should the next settings field come with a test helper, so adding a field stops touching every full-settings literal? | note:

- [x] do merge | merge pm/2026-12-16-terminal-line-height-setting into main
