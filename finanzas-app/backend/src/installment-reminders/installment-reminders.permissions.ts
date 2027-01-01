import { ForbiddenException } from '@nestjs/common';
import { ObligationType } from '../database/entities/installment-confirmation.entity';

/**
 * Permission resource of each obligation type (same semantics as PermissionGuard:
 * admin bypasses, everyone else needs the matching module/action grant).
 *
 * The seeded permissions catalog (permission.entity.ts) only has `debts`,
 * `purchases` and `emergency_fund`. Cuotas/loans/credit-cards are not catalog
 * modules yet, so each one accepts its logical resource name (in case a custom
 * role grants it) or falls back consistently to the closest catalog resource:
 *   - cuota          -> `cuotas` (fallback `purchases`, "compras a plazos")
 *   - loan           -> `loans` (fallback `debts`)
 *   - card minimum   -> `credit-cards` (fallback `debts`)
 *   - fixed debt     -> `debts`
 */
export const OBLIGATION_PERMISSION_RESOURCES: Record<
  ObligationType,
  { module: string; fallback: string }
> = {
  [ObligationType.CUOTA]: { module: 'cuotas', fallback: 'purchases' },
  [ObligationType.LOAN]: { module: 'loans', fallback: 'debts' },
  [ObligationType.CARD_MINIMUM]: { module: 'credit-cards', fallback: 'debts' },
  [ObligationType.DEBT]: { module: 'debts', fallback: 'debts' },
};

function permissionsOf(user: any): Array<{ module: string; action: string }> {
  const permissions: Array<{ module: string; action: string }> = [];
  for (const role of user?.roles ?? []) {
    for (const permission of role?.permissions ?? []) {
      if (permission?.module && permission?.action) permissions.push(permission);
    }
  }
  return permissions;
}

function isAdmin(user: any): boolean {
  return !!user?.roles?.some((role: any) => role?.name === 'admin');
}

export function hasReminderPermission(user: any, module: string, action: string): boolean {
  if (isAdmin(user)) return true;
  return permissionsOf(user).some((p) => p.module === module && p.action === action);
}

/** True when the user has `action` on the obligation's resource (or its catalog fallback). */
export function canActOnObligation(user: any, obligationType: ObligationType, action: string): boolean {
  const resource = OBLIGATION_PERMISSION_RESOURCES[obligationType];
  if (!resource) return false;
  return (
    hasReminderPermission(user, resource.module, action) ||
    hasReminderPermission(user, resource.fallback, action)
  );
}

export function assertCanActOnObligation(
  user: any,
  obligationType: ObligationType,
  action: string,
): void {
  if (!canActOnObligation(user, obligationType, action)) {
    throw new ForbiddenException('No tienes permiso para esta acción');
  }
}

/** GET pending is allowed with view on at least one of the reminder resources. */
export function canViewAnyReminder(user: any): boolean {
  if (isAdmin(user)) return true;
  return Object.values(OBLIGATION_PERMISSION_RESOURCES).some(
    ({ module, fallback }) =>
      hasReminderPermission(user, module, 'view') || hasReminderPermission(user, fallback, 'view'),
  );
}
