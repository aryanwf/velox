# Review of the city's own identity (PR #204)

Independent agent review, by reading, merged with main and tested together with the light half (#203): typecheck, 173 city and graphics tests and the production build pass. The reviewer has seen City's six pictures with both halves.

- The Orrery hangs clear of the road and the camera, its feet stand back from the lane barriers, and nothing heavy hangs in front of it. A test covers all three.
- Its globes move in the shader and glow steadily, so there is no flicker and nothing to upload.
- Moon signals can be told apart by shape alone and by colour alone.
- Draw calls and triangles stay about the same. The Orrery's square costs about 0.5 ms more than an ordinary street.

**Open:** old against new frame time for the whole city. By decision of the coordinator it follows, and more than 1 ms gets a follow-up.
