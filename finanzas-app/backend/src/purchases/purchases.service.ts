import { reuseByClientId, saveOrReuse } from '../common/utils/client-id';
import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PurchaseList } from '../database/entities/purchase-list.entity';
import { BudgetService } from '../budget/budget.service';
import { PurchaseItem, PurchaseStatus } from '../database/entities/purchase-item.entity';
import { HouseCurrenciesService } from '../house-currencies/house-currencies.service';
import { todayInAppTimezone } from '../common/dates';

type Rates = Record<string, number | null> | undefined;

@Injectable()
export class PurchasesService {
  constructor(
    @InjectRepository(PurchaseList) private listRepo: Repository<PurchaseList>,
    @InjectRepository(PurchaseItem) private itemRepo: Repository<PurchaseItem>,
    private readonly budgetService: BudgetService,
    // Optional so lightweight constructions (tests) keep working without conversion.
    @Optional() private readonly houseCurrenciesService?: HouseCurrenciesService,
  ) {}

  private async getRates(houseId: string): Promise<Rates> {
    return this.houseCurrenciesService ? this.houseCurrenciesService.getRates(houseId) : undefined;
  }

  /**
   * Snapshot of a purchase item in the house local currency (S7). Purchase
   * items have no explicit date column: their date is `createdAt`, taken in
   * the app timezone (America/Havana). The rate lookup uses the newest rate
   * on/before that date; the earliest later rate is only a last resort.
   * Returns null when the service/rate is unavailable (snapshot stays null
   * and reads fall back to read-time conversion).
   */
  private async resolveSnapshot(
    houseId: string,
    quantity: number,
    unitPrice: number,
    currency: string | null | undefined,
    onDate: string,
  ): Promise<{ amountLocal: number; exchangeRate: number } | null> {
    if (!this.houseCurrenciesService) return null;
    const resolved = await this.houseCurrenciesService.resolveSnapshotRate(houseId, currency, onDate);
    if (!resolved) return null;
    const amount = quantity * unitPrice;
    return {
      amountLocal: Math.round(amount * resolved.rate * 100) / 100,
      exchangeRate: resolved.rate,
    };
  }

  /** App-timezone calendar date of the item (createdAt; falls back to today). */
  private itemDate(item: { createdAt?: Date | string }): string {
    const raw = item?.createdAt ? new Date(item.createdAt) : null;
    return raw && !Number.isNaN(raw.getTime()) ? todayInAppTimezone(raw) : todayInAppTimezone();
  }

  private formatItemResponse(item: PurchaseItem): any {
    return { ...item };
  }

  async findAllLists(houseId?: string) {
    if (!houseId) return [];
    const lists = await this.listRepo.find({
      where: { house: { id: houseId } },
      relations: ['items'],
      order: { createdAt: 'DESC' },
    });
    const shoppingBudget = lists.length > 0 ? await this.budgetService.getShoppingBudget(houseId) : null;
    const rates = lists.length > 0 ? await this.getRates(houseId) : undefined;
    return lists.map(list => this.withBudget(list, shoppingBudget, rates));
  }

  async findOneList(id: string, houseId: string) {
    const list = await this.listRepo.findOne({
      where: { id, house: { id: houseId } },
      relations: ['items'],
    });
    if (!list) throw new NotFoundException('Lista no encontrada');
    const shoppingBudget = await this.budgetService.getShoppingBudget(houseId);
    return this.withBudget(list, shoppingBudget, await this.getRates(houseId));
  }

  /** The budget always comes from the budget module (0 when it defines none); the stored column is never read. */
  private withBudget(list: PurchaseList, shoppingBudget: number | null, rates?: Rates) {
    const synced = shoppingBudget != null;
    const resolved = { ...list, budget: shoppingBudget ?? 0 };
    return { ...resolved, budgetSynced: synced, summary: this.calcSummary(resolved as PurchaseList, rates) };
  }

  private async loadOwnedList(id: string) {
    const row = await this.listRepo.findOne({ where: { id }, relations: { house: true } });
    return row ? { row, ownerHouseId: row.house?.id ?? null } : null;
  }

  async createList(dto: any, houseId: string) {
    // A retried send of the same client id returns the list already stored instead of duplicating it.
    const existing = await reuseByClientId(dto?.id, houseId, (id) => this.loadOwnedList(id));
    if (existing) return existing;
    const list = this.listRepo.create({ ...dto, house: { id: houseId } } as Partial<PurchaseList>);
    return saveOrReuse(
      () => this.listRepo.save(list),
      async () => (dto?.id ? (await this.loadOwnedList(dto.id))?.row ?? null : null),
    );
  }

  async updateList(id: string, houseId: string, dto: any) {
    const list = await this.listRepo.findOne({ where: { id, house: { id: houseId } } });
    if (!list) throw new NotFoundException('Lista no encontrada');
    // The budget module is the source of truth: manual budget edits are ignored.
    const { budget: _budget, ...rest } = dto ?? {};
    Object.assign(list, rest);
    await this.listRepo.save(list);
    return this.findOneList(id, houseId);
  }

  async removeList(id: string, houseId: string) {
    const list = await this.listRepo.findOne({ where: { id, house: { id: houseId } } });
    if (!list) throw new NotFoundException('Lista no encontrada');
    await this.listRepo.remove(list);
    return { message: 'Lista eliminada' };
  }

  async addItem(listId: string, houseId: string, dto: any) {
    const list = await this.listRepo.findOne({ where: { id: listId, house: { id: houseId } } });
    if (!list) throw new NotFoundException('Lista no encontrada');
    // A retried send of the same client id returns the line already stored instead of duplicating it.
    const existing = await reuseByClientId(dto.id, houseId, (id) => this.loadOwnedItem(id));
    if (existing) return this.formatItemResponse(existing);
    const quantity = Number(dto.quantity ?? 0);
    const unitPrice = Number(dto.unitPrice ?? 0);
    const snapshot = await this.resolveSnapshot(
      houseId, quantity, unitPrice, dto.currency, todayInAppTimezone(),
    );
    const item = this.itemRepo.create({ ...dto, list, ...(snapshot ?? {}) });
    const saved = await saveOrReuse(
      () => this.itemRepo.save(item as unknown as PurchaseItem),
      async () => (dto.id ? (await this.loadOwnedItem(dto.id))?.row ?? null : null),
    );
    return this.formatItemResponse(saved);
  }

  private async loadOwnedItem(id: string) {
    const row = await this.itemRepo.findOne({ where: { id }, relations: { list: { house: true } } });
    return row ? { row, ownerHouseId: row.list?.house?.id ?? null } : null;
  }

  async updateItem(itemId: string, houseId: string, dto: any) {
    const item = await this.itemRepo
      .createQueryBuilder('i')
      .innerJoin('i.list', 'list')
      .innerJoin('list.house', 'house')
      .where('i.id = :itemId AND house.id = :houseId', { itemId, houseId })
      .getOne();
    if (!item) throw new NotFoundException('Producto no encontrado');
    const oldQuantity = Number(item.quantity ?? 0);
    const oldUnitPrice = Number(item.unitPrice ?? 0);
    const oldCurrency = item.currency ?? null;
    const newQuantity = dto.quantity !== undefined ? Number(dto.quantity) : oldQuantity;
    const newUnitPrice = dto.unitPrice !== undefined ? Number(dto.unitPrice) : oldUnitPrice;
    const newCurrency = dto.currency !== undefined ? dto.currency : oldCurrency;
    const existingDate = this.itemDate(item);
    const incomingDate = typeof dto.fecha === 'string' && dto.fecha ? dto.fecha.slice(0, 10) : existingDate;
    const changed =
      newQuantity !== oldQuantity ||
      newUnitPrice !== oldUnitPrice ||
      (newCurrency ?? null) !== oldCurrency ||
      incomingDate !== existingDate;

    Object.assign(item, dto);
    if (changed) {
      const snapshot = await this.resolveSnapshot(
        houseId, newQuantity, newUnitPrice, newCurrency, incomingDate,
      );
      item.amountLocal = snapshot?.amountLocal ?? null;
      item.exchangeRate = snapshot?.exchangeRate ?? null;
    }
    const saved = await this.itemRepo.save(item);
    return this.formatItemResponse(saved);
  }

  async removeItem(itemId: string, houseId: string) {
    const item = await this.itemRepo
      .createQueryBuilder('i')
      .innerJoin('i.list', 'list')
      .innerJoin('list.house', 'house')
      .where('i.id = :itemId AND house.id = :houseId', { itemId, houseId })
      .getOne();
    if (!item) throw new NotFoundException('Producto no encontrado');
    await this.itemRepo.remove(item);
    return { message: 'Producto eliminado' };
  }

  /**
   * Item totals in the house local currency. Uses the stored `amountLocal`
   * snapshot (S7) so past months never change when rates update; only rows
   * without a snapshot (legacy/pre-backfill or written with no rate) fall
   * back to read-time conversion with `rates`. Items without a currency are
   * local; an item whose currency has no rate is left out and reported in
   * missingRates. NULL-snapshot rows are still included through the fallback;
   * there is no "estimated" API flag pattern yet, so no UI label is added
   * (documented S8/T8 decision).
   */
  private calcSummary(list: PurchaseList, rates?: Rates) {
    const items = list.items || [];
    const missing = new Set<string>();
    const total = items.reduce((s, i) => {
      if (i.amountLocal != null) return s + Number(i.amountLocal);
      const amount = Number(i.quantity || 0) * Number(i.unitPrice || 0);
      if (!rates || !i.currency) return s + amount;
      const rate = rates[i.currency];
      if (rate == null) {
        missing.add(i.currency);
        return s;
      }
      return s + amount * rate;
    }, 0);
    const budget = Number(list.budget || 0);
    const remaining = budget > 0 ? budget - total : null;

    let status = '✅ Justo';
    if (remaining !== null && remaining < 0) status = '🔴 Excedido';
    else if (remaining !== null && budget > 0 && remaining < budget * 0.1) status = '⚠️ Ajustado';

    return {
      total,
      budget,
      remaining,
      status,
      purchased: items.filter(i => i.status === PurchaseStatus.PURCHASED).length,
      pending: items.filter(i => i.status === PurchaseStatus.PENDING).length,
      count: items.length,
      missingRates: [...missing],
    };
  }
}
