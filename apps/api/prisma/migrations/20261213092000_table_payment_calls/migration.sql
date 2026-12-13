-- QR menu payment step: a guest can ask to pay by card at the table (the waiter
-- brings the card terminal) or in cash; both reach the waiter as a call.
ALTER TYPE "WaiterCallReason" ADD VALUE IF NOT EXISTS 'pay_card';
ALTER TYPE "WaiterCallReason" ADD VALUE IF NOT EXISTS 'pay_cash';
