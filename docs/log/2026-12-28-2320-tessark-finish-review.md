# Review of the finished tail of the Tessark (PR #213)

Independent agent review, by reading and by comparing the old and the new model file. Its pictures were approved before the merge. Typecheck and the vehicle and camera tests pass on current main.

- **Model:** every part is there under its name; size, wheels and the places of the lamps are the same, so damage points and lettering fit.
- **Light:** the lamps of all five cars now have an inner edge as well, for the player, rivals and glass alike. Red stays close to the lamps, and pale paint gets less help from the street light.
- **The lamp behind the player's car** is gone. Render draws the brake light on the road for every car.
- **Cost:** about 23,600 triangles more near the camera with every option, some 12 %. Frame time was not measured in this review.

**Not tried:** the other four cars at night with the new light.
