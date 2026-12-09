import type { KitchenTicketStatus, OrderStatus } from '@cosmospos/types';

/**
 * Allowed order status transitions. Any transition not listed is rejected by
 * the API (HTTP 409) and is never written to order_status_history.
 */
export const ORDER_STATUS_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  draft: ['placed', 'cancelled'],
  placed: ['pending_acceptance', 'cancelled'],
  pending_acceptance: ['accepted', 'rejected', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['partially_ready', 'ready', 'cancelled'],
  partially_ready: ['ready', 'cancelled'],
  ready: ['picked_up'],
  // Delivery orders finish when the courier takes them (no table service).
  picked_up: ['served', 'completed'],
  served: ['completed'],
  rejected: [],
  cancelled: [],
  completed: [],
};

export const TERMINAL_ORDER_STATUSES: readonly OrderStatus[] = [
  'rejected',
  'cancelled',
  'completed',
];

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_STATUS_TRANSITIONS[from].includes(to);
}

export const KITCHEN_TICKET_TRANSITIONS: Readonly<
  Record<KitchenTicketStatus, readonly KitchenTicketStatus[]>
> = {
  new: ['pending_acceptance', 'accepted', 'rejected', 'cancelled'],
  pending_acceptance: ['accepted', 'rejected', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['partially_ready', 'ready', 'cancelled'],
  partially_ready: ['ready', 'cancelled'],
  ready: [],
  rejected: [],
  cancelled: [],
};

export function canTransitionTicket(from: KitchenTicketStatus, to: KitchenTicketStatus): boolean {
  return KITCHEN_TICKET_TRANSITIONS[from].includes(to);
}
