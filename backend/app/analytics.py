from datetime import date, timedelta
from decimal import Decimal
from collections import defaultdict

def total(rows):
    return sum((Decimal(str(r['amount'])) for r in rows), Decimal('0.00'))

def analyze(expenses, income, today: date, month: str):
    start = date.fromisoformat(month + '-01')
    end = (start.replace(day=28)+timedelta(days=4)).replace(day=1)
    previous = (start-timedelta(days=1)).replace(day=1)
    week = today-timedelta(days=today.weekday())
    monthly = [r for r in expenses if start.isoformat()<=r['date']<end.isoformat()]
    prior = [r for r in expenses if previous.isoformat()<=r['date']<start.isoformat()]
    current = total(monthly)
    elapsed = (today-start).days+1 if start<=today<end else ((end-start).days if today>=end else 0)
    categories = defaultdict(lambda: Decimal('0'))
    daily = defaultdict(lambda: Decimal('0'))
    for r in monthly:
        categories[r['category']] += Decimal(str(r['amount']))
        daily[r['date']] += Decimal(str(r['amount']))
    insights=[]
    if categories:
        top=max(categories,key=categories.get)
        insights.append(f'{top} is your largest category this month: INR {categories[top]:,.2f}.')
    prior_total=total(prior)
    if prior_total:
        change=(current-prior_total)/prior_total*100
        insights.append(f'Selected-month spending is {abs(change):.1f}% {"higher" if change>=0 else "lower"} than the previous full month. Partial months are not like-for-like comparisons.')
    for cat in ('Transportation','Food & Dining'):
        before=total([r for r in prior if r['category']==cat])
        if before and cat in categories:
            delta=(categories[cat]-before)/before*100
            insights.append(f'{cat}: {delta:+.1f}% versus the previous full month.')
    if daily:
        peak=max(daily,key=daily.get)
        insights.append(f'Your highest-spending day was {date.fromisoformat(peak).strftime("%A, %d %B")}: INR {daily[peak]:,.2f}.')
    discretionary=sum((categories[c] for c in ('Shopping','Entertainment','Subscriptions')),Decimal('0'))
    if discretionary:
        insights.append(f'What-if: spending 10% less on shopping, entertainment and subscriptions would retain INR {discretionary*Decimal("0.10"):,.2f}, based on this month’s records.')
    monthly_income=total([r for r in income if start.isoformat()<=r['date']<end.isoformat()])
    return {'today':total([r for r in expenses if r['date']==today.isoformat()]),
        'week':total([r for r in expenses if week.isoformat()<=r['date']<=(week+timedelta(days=6)).isoformat()]),
        'year':total([r for r in expenses if r['date'].startswith(str(today.year))]),
        'overall':total(expenses),'month':current,'previous_month':prior_total,
        'income':monthly_income,'savings':monthly_income-current,
        'total_savings':total(income)-total(expenses),
        'daily_average':(current/elapsed).quantize(Decimal('0.01')) if elapsed else Decimal('0.00'),
        'count':len(monthly),'highest':max(monthly,key=lambda r:Decimal(str(r['amount'])),default=None),
        'categories':[{'name':k,'amount':v} for k,v in sorted(categories.items(),key=lambda p:p[1],reverse=True)],
        'daily':[{'date':(start+timedelta(days=i)).isoformat(),'amount':daily[(start+timedelta(days=i)).isoformat()]} for i in range((end-start).days)],
        'insights':insights}
