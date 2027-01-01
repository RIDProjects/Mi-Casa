import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { reuseByClientId, saveOrReuse } from '../common/utils/client-id';
import { Cuota } from '../database/entities/cuota.entity';
import { CreateCuotaDto } from './dto/create-cuota.dto';
import { addMonthsClamped } from '../common/dates';

@Injectable()
export class CuotasService {
  constructor(
    @InjectRepository(Cuota) private repo: Repository<Cuota>,
  ) {}

  private computeFields(c: Cuota) {
    const remaining = c.totalInstallments - c.paidInstallments;
    // Always offset from the stored start date so the original day is kept
    // (31st -> Feb 28 -> Mar 31) instead of drifting after a clamp.
    const nextPaymentDate = addMonthsClamped(String(c.startDate), c.paidInstallments);

    return {
      ...c,
      remainingInstallments: remaining,
      remainingAmount: Math.round(remaining * Number(c.installmentAmount) * 100) / 100,
      nextPaymentDate,
      isCompleted: c.paidInstallments >= c.totalInstallments,
    };
  }

  async findByHouse(houseId: string) {
    const cuotas = await this.repo.find({
      where: { house: { id: houseId } },
      order: { createdAt: 'DESC' },
    });
    return cuotas.map(c => this.computeFields(c));
  }

  // El DTO usa cardLastFour (nombre real que manda el frontend); la entidad
  // sigue usando la columna cardLast4. Se mapea explícitamente acá en vez de
  // spread directo para no perder el dato silenciosamente (TypeORM ignora
  // propiedades que no existen como columna).
  private toEntityFields(dto: Partial<CreateCuotaDto>): Partial<Cuota> {
    const { cardLastFour, ...rest } = dto;
    const fields: Partial<Cuota> = { ...rest };
    if (cardLastFour !== undefined) fields.cardLast4 = cardLastFour;
    return fields;
  }

  private async loadOwned(id: string) {
    const row = await this.repo.findOne({ where: { id }, relations: { house: true } });
    return row ? { row, ownerHouseId: row.house?.id ?? null } : null;
  }

  async create(dto: CreateCuotaDto, houseId: string) {
    // A retried send of the same client id returns the cuota already stored instead of duplicating it.
    const existing = await reuseByClientId(dto.id, houseId, (id) => this.loadOwned(id));
    if (existing) return this.computeFields(existing);
    const cuota = this.repo.create({
      ...(dto.id ? { id: dto.id } : {}),
      ...this.toEntityFields(dto),
      paidInstallments: dto.paidInstallments ?? 0,
      house: { id: houseId } as any,
    });
    const saved = await saveOrReuse(
      () => this.repo.save(cuota),
      async () => (dto.id ? (await this.loadOwned(dto.id))?.row ?? null : null),
    );
    return this.computeFields(saved);
  }

  async update(id: string, houseId: string, dto: Partial<CreateCuotaDto>) {
    const cuota = await this.repo.findOne({ where: { id, house: { id: houseId } } });
    if (!cuota) throw new NotFoundException('Cuota no encontrada');
    Object.assign(cuota, this.toEntityFields(dto));
    const saved = await this.repo.save(cuota);
    return this.computeFields(saved);
  }

  async remove(id: string, houseId: string) {
    const cuota = await this.repo.findOne({ where: { id, house: { id: houseId } } });
    if (!cuota) throw new NotFoundException('Cuota no encontrada');
    await this.repo.remove(cuota);
    return { message: 'Cuota eliminada' };
  }

  /**
   * True while `month` (YYYY-MM) is still an unpaid installment of the cuota:
   * starts at startDate's month and is already covered once paidInstallments has
   * advanced past that month's index (e.g. the user advanced it manually).
   */
  async isDueForMonth(id: string, houseId: string, month: string, manager?: EntityManager): Promise<boolean> {
    const cuota = manager
      ? await manager.findOne(Cuota, { where: { id, house: { id: houseId } } })
      : await this.repo.findOne({ where: { id, house: { id: houseId } } });
    if (!cuota) return false;
    const startMatch = /^(\d{4})-(\d{2})/.exec(String(cuota.startDate ?? '').slice(0, 10));
    const monthMatch = /^(\d{4})-(\d{2})/.exec(String(month ?? '').slice(0, 7));
    if (!startMatch || !monthMatch) return false;
    const startIndex = Number(startMatch[1]) * 12 + (Number(startMatch[2]) - 1);
    const monthIndex = Number(monthMatch[1]) * 12 + (Number(monthMatch[2]) - 1);
    const installmentIndex = monthIndex - startIndex;
    if (installmentIndex < 0) return false;
    const paid = Number(cuota.paidInstallments ?? 0);
    const total = Number(cuota.totalInstallments ?? 0);
    if (paid >= total) return false;
    return paid <= installmentIndex;
  }

  async payInstallment(id: string, houseId: string, manager?: EntityManager) {
    const cuota = manager
      ? await manager.findOne(Cuota, {
          where: { id, house: { id: houseId } },
          lock: { mode: 'pessimistic_write' },
        })
      : await this.repo.findOne({ where: { id, house: { id: houseId } } });
    if (!cuota) throw new NotFoundException('Cuota no encontrada');
    cuota.paidInstallments = Math.min(cuota.paidInstallments + 1, cuota.totalInstallments);
    const saved = manager ? await manager.save(Cuota, cuota) : await this.repo.save(cuota);
    return this.computeFields(saved);
  }

  async getMonthlyCommitment(houseId: string) {
    const cuotas = await this.repo.find({ where: { house: { id: houseId } } });
    const active = cuotas.filter(c => c.paidInstallments < c.totalInstallments);
    const monthly = active.reduce((s, c) => s + Number(c.installmentAmount), 0);
    return {
      monthlyCommitment: Math.round(monthly * 100) / 100,
      activeCount: active.length,
      totalRemainingDebt: active.reduce((s, c) => {
        const rem = (c.totalInstallments - c.paidInstallments) * Number(c.installmentAmount);
        return s + rem;
      }, 0),
    };
  }

  async getActiveCuotas(houseId: string) {
    const cuotas = await this.repo.find({ where: { house: { id: houseId } } });
    return cuotas
      .filter(c => c.paidInstallments < c.totalInstallments)
      .map(c => this.computeFields(c));
  }
}
