---
"pstdio": minor
"@pstdio/sdk": minor
---

Extension views can save a choice that stays on one device. `client.preferences.set(name, value, { scope: "device" })` stores the value for the active project on this device only, so view state such as a canvas camera or zoom no longer follows you to other devices.
