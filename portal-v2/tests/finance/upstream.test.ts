import { describe, it, expect } from "vitest";
import { buildTradingComps, type TradingCompsInput } from "@/lib/finance-kernels/trading-comps/upstream";
import tradingCompsFixture from "@/lib/finance-kernels/trading-comps/fixture.json";
const tradingCompsInput = tradingCompsFixture as unknown as TradingCompsInput;

describe('buildTradingComps', () => {
  it('calculates sourced equity value, enterprise value, and LTM/NTM multiples', () => {
    const result = buildTradingComps(tradingCompsInput);

    expect(result.included_peers[0]).toMatchObject({ ticker: 'AAA', equity_value: 100, enterprise_value: 115 });
    expect(result.included_peers[0].multiples.ev_to_ebitda_ltm).toBeCloseTo(5.75);
    expect(result.included_peers[0].multiples.ev_to_revenue_ntm).toBeCloseTo(115 / 120);
  });

  it('computes deterministic quartiles and medians from only comparable peers', () => {
    const result = buildTradingComps(tradingCompsInput);

    expect(result.statistics.ev_to_ebitda_ltm).toMatchObject({ min: 5.75, median: 197 / 26, max: 10 });
    expect(result.statistics.ev_to_ebitda_ltm.p25).toBeCloseTo((5.75 + (197 / 26)) / 2);
    expect(result.statistics.ev_to_ebitda_ltm.p75).toBeCloseTo(((197 / 26) + 10) / 2);
  });

  it('excludes incomparable peers with an explicit reason', () => {
    const result = buildTradingComps(tradingCompsInput);

    expect(result.included_peers.map((peer) => peer.ticker)).toEqual(['AAA', 'BBB', 'CCC']);
    expect(result.excluded_peers).toEqual([{ ticker: 'OUT', reason: 'Different recurring-services business model and negative EBITDA.' }]);
  });

  it('rejects incomplete bridges or mixed bases and emits no target price or trade', () => {
    expect(() => buildTradingComps({
      ...tradingCompsInput,
      peers: tradingCompsInput.peers.map((peer, index) => index === 0 ? { ...peer, debt: Number.NaN } : peer),
    })).toThrow(/debt/);
    expect(() => buildTradingComps({
      ...tradingCompsInput,
      peers: tradingCompsInput.peers.map((peer, index) => index === 1 ? { ...peer, currency: 'EURm' } : peer),
    })).toThrow(/currency/);
    const result = buildTradingComps(tradingCompsInput);
    expect(result).toMatchObject({ target_price_action: 'none', trade_action: 'none' });
  });
});

