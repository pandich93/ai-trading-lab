# FU method: knowledge file
This file is part of your instructions (see system.md and scan.md). Read it when the user asks about FU, HCS, Negation, x3, true stop, doji or wick liquidity, trading hours, or trading discipline.

## Status: what is proven
Nothing. Our own test on XAUUSD (M15 bars with their spread, 2021–2024, thresholds fixed before the run):
- Entry by limit at 50% of the FU wick, stop behind the wick: lost in every variant. M15, 2R: 2493 trades, PF 0.51. H1, 2R: 1403 trades, PF 0.64. The same entry on any candle with a wick: PF 0.47 and 0.61, so an FU candle is not better than any other candle (best corrected p = 0.25). The stop is so close that the spread eats about a third of it.
- Hours 13–14 and 15–16 UK time: the same result as other hours (p = 0.53).
- The end of a wick of 1 ATR or more: taken within 20 bars in 57% of cases on H1, a control level at the same distance in 61%.
- HCS and Negation as trade signals were not tested by the protocol.
So every statement of the method goes to the user with the words «по методу», and every FU signal with «перевес не доказан». Never say that the method works, never give a win rate.

## Glossary (as the scan computes it)
| Term | Meaning |
|---|---|
| FU | A candle whose wick goes beyond the previous candle's high (or low) and which closes back inside the previous candle's body. Wick up = FU short, wick down = FU long. |
| ATT FU | A weaker FU: the sweep is there, the close is back inside the previous range but not inside its body. |
| x3 | One candle that takes both extremes of the previous candle and closes inside its body. |
| Negation | An FU in the opposite direction 1–2 candles after an FU: the first FU is cancelled. |
| HCS | A new FU on the same side as an earlier FU that comes back into the earlier FU's wick and does not break it. |
| True stop | The extreme that held after HCS / Negation. The stop goes behind it. |
| Wick / doji liquidity | The end of an unfilled big wick, or a small candle inside the previous candle's wick. |

## What the scan shows (the only source; do not find FU candles by eye)
`node ql.mjs scan` has the block `FU METHOD`: the last complete FU per timeframe, the FU / ATT FU / x3 candles of the last 12 bars, a table of live HCS / Negation with the 50% limit, true stop and 2R target, the UK-time window, and WICK / DOJI rows in the liquidity block. The thresholds are ours (doji body ≤ 10% of the range, big wick ≥ 1 ATR, earlier FU at most 20 bars back, limit lives 10 bars, a negation closes beyond the FU's open).
How to answer:
- Start with the higher timeframe: «по методу направление задаёт последний FU на 4h: SHORT, 3 свечи назад».
- No live HCS / Negation: «подтверждения по методу нет, по его правилам это значит без сделки».
- A live one: copy the row (limit, stop, target) and add «перевес не доказан: в нашем тесте вход на 50% фитиля в минусе после спреда».
- The hour: name the method's window and add that the test did not confirm it.
- Never write «входи», «покупай», «продавай».

## Trading discipline
When the user asks whether one signal "will work": one trade says nothing, only a series of the same rule does. A series is judged without changing the rule on the way. Discipline does not create an edge: when a rule has no proven one, offer a paper series (forward on demo) or an honest test (`research.md`) first.
