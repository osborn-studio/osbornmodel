# Independent arithmetic vectors

Transaction fixture: EV = equity value + assumed debt − acquired cash.

| Deal | EV | EV/revenue | EV/EBITDA | Unaffected premium |
|---|---:|---:|---:|---:|
| A | 500+50−20 = 530 | 2.65 | 13.25 | 10/8−1 = 0.25 |
| B | 300+20−10 = 310 | 2.0666666667 | 10.3333333333 | 15/12−1 = 0.25 |
| C | 420+35−15 = 440 | 2.4444444444 | 12.2222222222 | 11.25/9−1 = 0.25 |

Median EV/EBITDA = 12.2222222222, range 10.3333333333–13.25, n=3. X/Y remain excluded. Percentiles linearly interpolate index `(n−1)p`. Arithmetic comparisons use relative floating tolerance ~1e-8; presentation rounds to at most four decimals without changing retained values.

Portfolio: 10 shares × USD 120 = USD 1,200; unrealized (120−100)×10 = USD 200; one priced USD position gives weight 100%, HHI 1. HKD 20×50 = 1,000 independently. No USD+HKD total. Changing USD shares to 20 yields USD 2,400.

Review synthetic base 100 and observation n close 100+n yields 5%, 20%, 60% at the three supported windows. Five total observations are insufficient for a 5d window. Six total support only 5d. 21 support 5d/20d. 61 support all three. Flat close 100 at an available endpoint gives exactly zero. Zero/negative/missing base gives unavailable. Hold has no directional hit or score; buy/add use positive direction, sell/trim/pass negative direction. These are descriptions of a prior action, never a new action recommendation.
