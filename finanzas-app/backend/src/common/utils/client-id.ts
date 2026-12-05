import { ConflictException } from '@nestjs/common';

/**
 * Idempotent creates by client-generated id. The mobile app can work offline, so it generates the real
 * UUID of every new row and may send the same create more than once (a retry after a timeout). Sending it
 * twice must leave one row and give the same answer.
 */

/** A row already stored under a client id, with the house that owns it. */
export interface StoredById<T> {
  row: T;
  ownerHouseId: string | null;
}

/** True when a save failed because the primary key already exists (Postgres unique violation). */
export function isUniqueViolation(error: any): boolean {
  return error?.code === '23505' || error?.driverError?.code === '23505';
}

/**
 * The row already stored under `id` for this house, or null when the id is new (or none was sent).
 * An id that belongs to another house is refused: a client id must never reveal or take over foreign data.
 */
export async function reuseByClientId<T>(
  id: string | undefined,
  houseId: string,
  load: (id: string) => Promise<StoredById<T> | null>,
): Promise<T | null> {
  if (!id) return null;
  const found = await load(id);
  if (!found) return null;
  if (found.ownerHouseId !== houseId) throw new ConflictException('Ese identificador ya está en uso');
  return found.row;
}

/** Saves; when a concurrent request already stored the same id, returns that row instead of failing. */
export async function saveOrReuse<T>(save: () => Promise<T>, reload: () => Promise<T | null>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (isUniqueViolation(error)) {
      const existing = await reload();
      if (existing) return existing;
    }
    throw error;
  }
}
