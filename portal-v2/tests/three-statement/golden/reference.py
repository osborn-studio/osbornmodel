"""Independent rational reference, v1. No TypeScript imports, no kernel execution.
Run from any cwd with Python standard library. Outputs checked-in golden v1.
Balance equations use the cash-flow and equity ledgers separately.
"""
from fractions import Fraction as Q
import json
from pathlib import Path
home = Path(__file__).parent
fixture = json.loads((home / '../../../lib/finance-kernels/three-statement/fixture.json').resolve().read_text())
def q(n): return Q(str(n))
def reference(input):
    prior = {k:q(v) for k,v in input['actual'].items() if isinstance(v,(int,float))}
    periods = []
    for raw in input['forecasts']:
        d = {k:q(v) for k,v in raw.items() if isinstance(v,(int,float))}
        sales = prior['revenue'] * (1+d['revenue_growth'])
        cost = sales * (1-d['gross_margin'])
        expense = sales*d['opex_percent_revenue']
        da = prior['net_ppe']*d['depreciation_percent_opening_ppe']
        profit = sales-cost-expense-da
        tax = max(Q(0),profit*d['tax_rate'])
        earnings = profit-tax
        ar, inv, ap = sales*d['dso']/365,cost*d['inventory_days']/365,cost*d['dpo']/365
        capital = sales*d['capex_percent_revenue']
        dividends = max(Q(0),earnings)*d['dividend_payout']
        ar_delta, inv_delta, ap_delta = ar-prior['accounts_receivable'],inv-prior['inventory'],ap-prior['accounts_payable']
        operating = earnings+da-ar_delta-inv_delta+ap_delta
        investing,financing = -capital,d['debt_change']-dividends
        cash = prior['cash']+operating+investing+financing
        re = prior['retained_earnings']+earnings-dividends
        ppe = prior['net_ppe']+capital-da
        debt = prior['debt']+d['debt_change']
        bs = dict(cash=cash,accounts_receivable=ar,inventory=inv,net_ppe=ppe,total_assets=cash+ar+inv+ppe,accounts_payable=ap,debt=debt,share_capital=prior['share_capital'],retained_earnings=re,total_liabilities_and_equity=ap+debt+prior['share_capital']+re)
        assert bs['total_assets'] == bs['total_liabilities_and_equity']
        income = dict(revenue=sales,cogs=cost,gross_profit=sales-cost,opex=expense,depreciation=da,ebit=profit,taxes=tax,net_income=earnings)
        cf = dict(net_income=earnings,depreciation=da,change_in_accounts_receivable=ar_delta,change_in_inventory=inv_delta,change_in_accounts_payable=ap_delta,operating_cash_flow=operating,capex=capital,investing_cash_flow=investing,debt_change=d['debt_change'],dividends=dividends,financing_cash_flow=financing,net_change_in_cash=operating+investing+financing)
        periods.append(dict(period=raw['period'],income_statement=income,balance_sheet=bs,cash_flow_statement=cf))
        prior.update(bs);prior['revenue']=sales
    return periods
bear = json.loads(json.dumps(fixture));bear['scenario']='bear'
for row in bear['forecasts']:
    row.update(revenue_growth=-0.15,gross_margin=0.25,opex_percent_revenue=0.30,dso=120,inventory_days=100,dpo=40,capex_percent_revenue=0.10,dividend_payout=0.20,debt_change=5)
    row['source_document_ids']=['stress-assumptions']
bear['sources'][1].update(id='stress-assumptions',url='https://example.com/fixtures/demo-industrial-bear-stress',title='Synthetic bear stress assumptions',notes='Declining sales, slower collections, lower margins, higher debt.')
for name,input in [('base',fixture),('bear',bear)]:
    vector=dict(version='1.0.0',reference='Python fractions rational ledger v1; no application kernel',tolerance=1e-9,input=input,periods=reference(input))
    (home/(name+'.v1.json')).write_text(json.dumps(vector,indent=2,default=lambda n:float(n))+'\n')
