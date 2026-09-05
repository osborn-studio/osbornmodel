# Independent golden vectors v1

`tests/three-statement/golden/{base,bear}.v1.json` are frozen numerical expectations. `reference.py` is an independent Python standard-library Fraction ledger that reads the vendored fixture and never imports or executes the TypeScript kernel. Tests read only frozen JSON, not the generator. All income, balance and cash-flow line items for all three forecast years are compared at absolute tolerance 1e-9, before display rounding.

Base retains the exact synthetic fixture (first year revenue 110, net income 15.36, dividends 3.072, retained earnings 54.288). Bear has -15% annual revenue, 25% gross margin, 30% opex, 120 DSO, 100 inventory days, 40 DPO, 10% capex and +5 debt each year. First bear year revenue 85, net income -9.25, no dividends, retained earnings 32.75 and debt 30. Rational balance-sheet equality is asserted independently in the reference. Negative earnings and cash are intentionally visible, without a plug.

To reproduce the reference only: `python3 tests/three-statement/golden/reference.py`; inspect any diff before changing a released vector. Separate tests perturb working-capital days, capex, taxes, payout, growth and debt, audit every roll-forward, and inject line-item corruption to prove ERROR detection.
