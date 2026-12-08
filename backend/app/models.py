from datetime import date as Date, time as Time
from decimal import Decimal
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from pydantic import BaseModel, Field, ConfigDict, field_validator

CATEGORIES = ['Food & Dining','Groceries','Transportation','Petrol / Diesel','Shopping','Entertainment','Education','Health','Bills & Electricity','Rent','Travel','Mobile Recharge','Subscriptions','Personal Care','Others']
PAYMENTS = ['Cash','UPI','Google Pay','PhonePe','Paytm','Debit Card','Credit Card','Bank Transfer']
class StrictModel(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)

class MoneyRecord(StrictModel):
    title: str = Field(min_length=1, max_length=150)
    amount: Decimal = Field(gt=0, le=Decimal('999999999999.99'), max_digits=14, decimal_places=2)

class SplitPerson(StrictModel):
    name: str = Field(min_length=1, max_length=80)
    amount: Decimal = Field(ge=0, max_digits=14, decimal_places=2)
class Split(StrictModel):
    mode: Literal['equal','custom']
    people: list[SplitPerson] = Field(min_length=2, max_length=20)

class Expense(MoneyRecord):
    category: str
    payment_method: str
    date: Date
    time: Time = Time(12, 0)
    notes: str = Field(default='', max_length=2000)
    receipt_path: str | None = Field(default=None, max_length=300)
    split: Split | None = None
    @field_validator('category')
    @classmethod
    def category_valid(cls, v):
        if v not in CATEGORIES: raise ValueError('Unknown category')
        return v
    @field_validator('payment_method')
    @classmethod
    def payment_valid(cls, v):
        if v not in PAYMENTS: raise ValueError('Unknown payment method')
        return v

class Income(MoneyRecord):
    source: Literal['Salary','Internship','Freelancing','Business','Other income']
    date: Date
    notes: str = Field(default='', max_length=2000)

class Budget(StrictModel):
    period: Literal['daily','weekly','monthly']
    category: str = 'All'
    amount: Decimal = Field(gt=0, le=Decimal('999999999999.99'), max_digits=14, decimal_places=2)
    @field_validator('category')
    @classmethod
    def valid_category(cls, v):
        if v != 'All' and v not in CATEGORIES: raise ValueError('Unknown category')
        return v

class Recurring(MoneyRecord):
    category: str
    payment_method: str
    frequency: Literal['daily','weekly','monthly','yearly']
    next_date: Date
    anchor_day: int = Field(ge=1, le=31)
    active: bool = True
    _category = field_validator('category')(Expense.category_valid.__func__)
    _payment = field_validator('payment_method')(Expense.payment_valid.__func__)

class Settings(StrictModel):
    timezone: str = 'Asia/Kolkata'
    theme: Literal['light','dark'] = 'light'
    @field_validator('timezone')
    @classmethod
    def valid_timezone(cls,v):
        try: ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError): raise ValueError('Use an IANA timezone, such as Asia/Kolkata')
        return v

class Profile(StrictModel):
    display_name: str = Field(max_length=100)
class PayRecurring(StrictModel):
    expected_date: Date

class SavedExpense(Expense):
    id: UUID
    recurring_id: UUID | None = None
    occurrence_date: Date | None = None
class SavedIncome(Income):
    id: UUID
class SavedRecurring(Recurring):
    id: UUID
class Backup(StrictModel):
    version: Literal[1]
    owner_id: UUID
    expenses: list[SavedExpense] = Field(max_length=100000)
    income: list[SavedIncome] = Field(max_length=100000)
    recurring_transactions: list[SavedRecurring] = Field(max_length=10000)
    budgets: list[Budget] = Field(max_length=1000)
    settings: Settings

class SaveExpense(StrictModel):
    id: UUID
    editing: bool
    expense: Expense
    frequency: Literal['daily','weekly','monthly','yearly'] | None = None
