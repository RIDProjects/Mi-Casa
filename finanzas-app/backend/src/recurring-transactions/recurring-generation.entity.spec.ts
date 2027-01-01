import 'reflect-metadata';
import { getMetadataArgsStorage } from 'typeorm';
import { RecurringGeneration } from '../database/entities/recurring-generation.entity';

describe('RecurringGeneration entity foreign keys (S11)', () => {
  const storage = getMetadataArgsStorage();
  const relations = storage.relations.filter((r) => r.target === RecurringGeneration);
  const joinColumns = storage.joinColumns.filter((c) => c.target === RecurringGeneration);

  it('declares both foreign keys so TypeORM synchronize keeps them', () => {
    expect(relations.map((r) => r.propertyName).sort()).toEqual(['recurring', 'transaction']);

    const byProperty = Object.fromEntries(joinColumns.map((c) => [c.propertyName, c]));
    expect(byProperty.recurring?.name).toBe('recurring_id');
    expect(byProperty.transaction?.name).toBe('transaction_id');
  });

  it('matches the migration constraints (cascade recurring, set null transaction)', () => {
    const byProperty = Object.fromEntries(relations.map((r) => [r.propertyName, r]));
    expect(byProperty.recurring?.options.onDelete).toBe('CASCADE');
    expect(byProperty.transaction?.options.onDelete).toBe('SET NULL');
    expect(byProperty.transaction?.options.nullable).toBe(true);
  });
});
