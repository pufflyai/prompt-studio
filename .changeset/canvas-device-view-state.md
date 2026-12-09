---
"canvas": minor
---

Only frame positions and saved parameter versions are shared with the project now. The camera (pan and zoom), frame themes and the version each frame shows stay on the device you chose them on, so looking around a canvas no longer uploads changes or changes what your other devices show. Camera, theme and version choices saved before are reset once.

Agents can no longer choose what a person's canvas shows: `parameters.select`, `compare.read`, `compare.update`, `review.read`, `review.update` and `review.playback` are removed. Motion frames start from their source values instead of a saved review.
