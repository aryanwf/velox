# Review of the highway landmarks (PR #130)

Independent agent review, by reading, merged with main after the career: typecheck and the 15 highway tests pass. The coordinator has seen the author's pictures; not run in a browser by the reviewer.

- **River ice:** the snow shader now reads its second road value as ice. Ramp banks and the median pass 0, so they stay snow.
- **Ground height:** ground, trees and village lights use the same function, so none of them float over the valley or sink into the hill.
- **Tunnel:** rain and snow use the shelter that the city tunnel already had.

Known and accepted: 10.9 ms per frame at the bridge by day, over the goal of 8.5 ms.