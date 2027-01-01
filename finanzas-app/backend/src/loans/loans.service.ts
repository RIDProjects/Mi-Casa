import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Loan } from '../database/entities/loan.entity';

interface LoanFrontendDto {
  tipo?: string;
  institucion?: string;
  deudaInicial?: number;
  deudaActual?: number;
  cuotaMensual?: number;
  notas?: string;
  diaPago?: number;
}

@Injectable()
export class LoansService {
  constructor(
    @InjectRepository(Loan) private repo: Repository<Loan>,
  ) {}

  private toFrontend(loan: Loan) {
    const progressPercent =
      loan.initialDebt > 0
        ? Math.min(
            100,
            Math.round(
              ((1 - Number(loan.currentDebt) / Number(loan.initialDebt)) * 100) * 10,
            ) / 10,
          )
        : 0;

    return {
      id:           loan.id,
      tipo:         loan.loanType,
      institucion:  loan.institution,
      deudaInicial: loan.initialDebt,
      deudaActual:  loan.currentDebt,
      cuotaMensual: loan.monthlyPayment,
      notas:        loan.notes,
      diaPago:      loan.paymentDay,
      createdAt:    loan.createdAt,
      updatedAt:    loan.updatedAt,
      progressPercent,
    };
  }

  private fromFrontend(dto: LoanFrontendDto): Partial<Loan> {
    return {
      loanType:      dto.tipo,
      institution:   dto.institucion,
      initialDebt:   dto.deudaInicial,
      currentDebt:   dto.deudaActual,
      monthlyPayment:dto.cuotaMensual,
      notes:         dto.notas,
      paymentDay:    dto.diaPago,
    };
  }

  async findByHouse(houseId: string): Promise<any[]> {
    if (!houseId) return [];
    const loans = await this.repo.find({
      where: { house: { id: houseId } },
      order: { createdAt: 'DESC' },
    });
    return loans.map(l => this.toFrontend(l));
  }

  async create(dto: LoanFrontendDto, houseId: string) {
    const loan = this.repo.create({
      ...this.fromFrontend(dto),
      house: { id: houseId } as any,
    });
    const saved = await this.repo.save(loan);
    return this.toFrontend(saved);
  }

  async update(id: string, houseId: string, dto: LoanFrontendDto) {
    const loan = await this.repo.findOne({ where: { id, house: { id: houseId } } });
    if (!loan) throw new NotFoundException('Crédito no encontrado');
    Object.assign(loan, this.fromFrontend(dto));
    const saved = await this.repo.save(loan);
    return this.toFrontend(saved);
  }

  async remove(id: string, houseId: string) {
    const loan = await this.repo.findOne({ where: { id, house: { id: houseId } } });
    if (!loan) throw new NotFoundException('Crédito no encontrado');
    await this.repo.remove(loan);
    return { message: 'Crédito eliminado' };
  }

  /**
   * Registers a monthly payment on the loan (S13 reminder confirmation): lowers the balance still owed,
   * never below zero. The "once per month" guarantee comes from the caller (the installment
   * confirmation row is unique per obligation and month).
   */
  async isDueForMonth(id: string, houseId: string, _month?: string, manager?: EntityManager): Promise<boolean> {
    const loan = manager
      ? await manager.findOne(Loan, { where: { id, house: { id: houseId } } })
      : await this.repo.findOne({ where: { id, house: { id: houseId } } });
    return !!loan && Number(loan.currentDebt ?? 0) > 0;
  }

  async registerPayment(id: string, houseId: string, amount: number, manager?: EntityManager) {
    const requested = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(requested) || requested <= 0) {
      throw new BadRequestException('El pago debe ser mayor a cero');
    }
    const loan = manager
      ? await manager.findOne(Loan, {
          where: { id, house: { id: houseId } },
          lock: { mode: 'pessimistic_write' },
        })
      : await this.repo.findOne({ where: { id, house: { id: houseId } } });
    if (!loan) throw new NotFoundException('Crédito no encontrado');
    const balance = Number(loan.currentDebt);
    const payment = Math.round(Math.min(requested, balance) * 100) / 100;
    if (payment <= 0) throw new BadRequestException('El crédito no tiene saldo pendiente');
    loan.currentDebt = Math.round((balance - payment) * 100) / 100;
    const saved = manager ? await manager.save(Loan, loan) : await this.repo.save(loan);
    return { loan: this.toFrontend(saved), amount: payment };
  }
}
