# Review of the trimmed traffic models (PR #143)

Independent agent review, by reading, merged with main after #138: typecheck and the 4 vehicle tests pass. The author compared old and new models by night and day; the reviewer has not run them.

- Triangle counts read from the seven files match the log: 19,600 to 21,000 per near car with glass and wheels.
- Names, one mesh per version and the vertex data are what the game expects.
- The tread of the tyres is drawn by the shader now, on wheels only.

Not measured: frame time. Not seen: the change between versions in motion.
