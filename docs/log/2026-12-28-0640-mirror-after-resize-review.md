# Review of the reflections after a new window size (PR #179)

Independent agent review, by reading, on main with the car numbers. Typecheck and the UI, graphics, rewind and session tests pass.

Both targets of the pipeline that own a depth texture get its new size before anything reads it, and after a rewind the crash is forgotten together with the clock. The author changed the size of a window in the browser: errors before, none after, and the reflections came back.

**Not tried:** fullscreen and dynamic resolution by name; they go through the same function.
