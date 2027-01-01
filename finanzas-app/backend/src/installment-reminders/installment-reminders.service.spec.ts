import 'reflect-metadata';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { InstallmentRemindersService } from './installment-reminders.service';
import { ConfirmationStatus, InstallmentConfirmation, ObligationType } from '../database/entities/installment-confirmation.entity';

// 2026-04-15 10:00 in America/Havana (UTC-4 in April).
const APR_15 = new Date('2026-04-15T14:00:00Z');

function build(overrides: {
  houses?: any[];
  cuotas?: any[];
  loans?: any[];
  debts?: any[];
  cards?: any[];
} = {}) {
  const manager: any = {
    findOne: jest.fn((...args: any[]) => repo.findOne(...args)),
    save: jest.fn(async (_entity: any, row: any) => row),
  };
  const repo: any = {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn((x: any) => x),
    save: jest.fn(async (x: any) => ({ id: 'c1', ...x })),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    manager: { transaction: jest.fn(async (cb: any) => cb(manager)) },
  };
  const housesRepo: any = { find: jest.fn().mockResolvedValue(overrides.houses ?? [{ id: 'h1' }]) };
  const cuotasService: any = {
    findByHouse: jest.fn().mockResolvedValue(overrides.cuotas ?? []),
    isDueForMonth: jest.fn().mockResolvedValue(true),
    payInstallment: jest.fn().mockResolvedValue({ id: 'q1', paidInstallments: 3, nextPaymentDate: '2026-05-15', isCompleted: false }),
  };
  const loansService: any = {
    findByHouse: jest.fn().mockResolvedValue(overrides.loans ?? []),
    isDueForMonth: jest.fn().mockResolvedValue(true),
    registerPayment: jest.fn().mockResolvedValue({ loan: { id: 'l1', deudaActual: 750 }, amount: 250 }),
  };
  const debtsService: any = {
    findAll: jest.fn().mockResolvedValue(overrides.debts ?? []),
    isDueForMonth: jest.fn().mockResolvedValue(true),
    registerFixedPayment: jest.fn().mockResolvedValue({ debt: { id: 'd1' }, payment: { id: 'c1', amount: 100 } }),
  };
  const creditCardsService: any = {
    findByHouse: jest.fn().mockResolvedValue(overrides.cards ?? []),
    isDueForMonth: jest.fn().mockResolvedValue(true),
    registerPayment: jest.fn().mockResolvedValue({ card: { id: 'k1', saldoActual: 350 }, amount: 50 }),
  };
  const inAppNotifications: any = {
    create: jest.fn(async (_houseId: string, data: any) => ({ id: 'n1', ...data })),
    createIfNotRecent: jest.fn().mockResolvedValue(null),
  };
  const service = new InstallmentRemindersService(
    repo,
    housesRepo,
    cuotasService,
    loansService,
    debtsService,
    creditCardsService,
    inAppNotifications,
  );
  return { service, repo, manager, housesRepo, cuotasService, loansService, debtsService, creditCardsService, inAppNotifications };
}

const loanDue = { id: 'l1', tipo: 'Auto', institucion: 'Banco', cuotaMensual: 250, deudaActual: 1000, diaPago: 15 };

describe('InstallmentRemindersService daily job (S13)', () => {
  const originalTz = process.env.APP_TIMEZONE;

  afterEach(() => {
    jest.useRealTimers();
    if (originalTz === undefined) delete process.env.APP_TIMEZONE;
    else process.env.APP_TIMEZONE = originalTz;
  });

  function at(date: Date) {
    delete process.env.APP_TIMEZONE;
    jest.useFakeTimers().setSystemTime(date);
  }

  it('creates one pending confirmation and one in-app notification on the due day', async () => {
    at(APR_15);
    const { service, repo, inAppNotifications } = build({ loans: [loanDue] });

    await expect(service.runForDay()).resolves.toEqual({ created: 1 });

    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({
      houseId: 'h1',
      obligationType: ObligationType.LOAN,
      obligationId: 'l1',
      month: '2026-04',
      amountLocal: 250,
      status: ConfirmationStatus.PENDING,
    }));
    expect(inAppNotifications.create).toHaveBeenCalledWith('h1', {
      type: 'installment_reminder_loan_l1_2026-04',
      title: 'Vence hoy',
      message: 'Vence hoy: Auto - Banco $250.00. ¿Lo pagaste?',
    });
  });

  it('does nothing on a day that is not the due day', async () => {
    at(new Date('2026-04-14T14:00:00Z'));
    const { service, repo, inAppNotifications } = build({ loans: [loanDue] });

    await expect(service.runForDay()).resolves.toEqual({ created: 0 });
    expect(repo.save).not.toHaveBeenCalled();
    expect(inAppNotifications.create).not.toHaveBeenCalled();
  });

  it('clamps day 31 to the last day of a 30-day month (April -> 30)', async () => {
    at(new Date('2026-04-30T14:00:00Z'));
    const { service, repo } = build({ loans: [{ ...loanDue, diaPago: 31 }] });

    await expect(service.runForDay()).resolves.toEqual({ created: 1 });

    const { service: s29, repo: repo29 } = build({ loans: [{ ...loanDue, diaPago: 31 }] });
    at(new Date('2026-04-29T14:00:00Z'));
    await expect(s29.runForDay()).resolves.toEqual({ created: 0 });
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(repo29.save).not.toHaveBeenCalled();
  });

  it('clamps day 31 to Feb 28 in a non-leap year', async () => {
    at(new Date('2026-02-28T14:00:00Z'));
    const { service } = build({ loans: [{ ...loanDue, diaPago: 31 }] });
    await expect(service.runForDay()).resolves.toEqual({ created: 1 });
  });

  it('is idempotent on reruns: a 23505 on the unique (obligation, month) creates nothing new', async () => {
    at(APR_15);
    const { service, repo, inAppNotifications } = build({ loans: [loanDue] });
    // Simulates UNIQUE(obligationType, obligationId, month) on the real table.
    const stored = new Set<string>();
    repo.save.mockImplementation(async (row: any) => {
      const key = `${row.obligationType}|${row.obligationId}|${row.month}`;
      if (stored.has(key)) throw { code: '23505' };
      stored.add(key);
      return { id: 'c1', ...row };
    });

    await expect(service.runForDay()).resolves.toEqual({ created: 1 });
    await expect(service.runForDay()).resolves.toEqual({ created: 0 });
    await expect(service.runForDay()).resolves.toEqual({ created: 0 });
    expect(inAppNotifications.create).toHaveBeenCalledTimes(1);
  });

  it('skips obligations without an amount (debt without fixed abono, card without minimum, loan with 0)', async () => {
    at(APR_15);
    const { service, repo, inAppNotifications } = build({
      debts: [{ id: 'd1', personName: 'Ana', amount: 500, monthlyPayment: null, paymentDay: 15, isPaid: false, type: 'i_owe' }],
      cards: [{ id: 'k1', tipo: 'credit', banco: 'B', nombreTarjeta: 'Visa', fechaPago: '15', pagoMinimo: null, saldoActual: 400 }],
      loans: [{ ...loanDue, cuotaMensual: 0 }],
      cuotas: [{ id: 'q1', description: 'Nevera', installmentAmount: 0, nextPaymentDate: '2026-04-15', isCompleted: false }],
    });

    await expect(service.runForDay()).resolves.toEqual({ created: 0 });
    expect(repo.save).not.toHaveBeenCalled();
    expect(inAppNotifications.create).not.toHaveBeenCalled();
  });

  it('creates the reminder for a cuota on its next payment date', async () => {
    at(APR_15);
    const { service, repo, inAppNotifications } = build({
      cuotas: [{ id: 'q1', description: 'Nevera', installmentAmount: 120, nextPaymentDate: '2026-04-15', isCompleted: false }],
    });

    await expect(service.runForDay()).resolves.toEqual({ created: 1 });
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({
      obligationType: ObligationType.CUOTA,
      obligationId: 'q1',
      amountLocal: 120,
      label: 'Nevera',
    }));
    expect(inAppNotifications.create).toHaveBeenCalledWith('h1', expect.objectContaining({
      message: 'Vence hoy: Nevera $120.00. ¿Lo pagaste?',
    }));
  });

  it('creates reminders for a debt with a fixed abono and a card minimum, capped to what is still owed', async () => {
    at(APR_15);
    const { service, repo } = build({
      debts: [{ id: 'd1', personName: 'Ana', amount: 40, monthlyPayment: 100, paymentDay: 15, isPaid: false, type: 'i_owe' }],
      cards: [{ id: 'k1', tipo: 'credit', banco: 'BANCO', nombreTarjeta: 'Visa', fechaPago: '15', pagoMinimo: 50, saldoActual: 400 }],
    });

    await expect(service.runForDay()).resolves.toEqual({ created: 2 });
    const created = repo.create.mock.calls.map((c: any[]) => c[0]);
    expect(created).toEqual(expect.arrayContaining([
      expect.objectContaining({ obligationType: ObligationType.DEBT, obligationId: 'd1', amountLocal: 40, label: 'Ana' }),
      expect.objectContaining({ obligationType: ObligationType.CARD_MINIMUM, obligationId: 'k1', amountLocal: 50, label: 'BANCO - Visa' }),
    ]));
  });

  it('ignores debts that are already paid, debts owed to the house and cards with no balance', async () => {
    at(APR_15);
    const { service, repo } = build({
      debts: [
        { id: 'd1', personName: 'Ana', amount: 500, monthlyPayment: 100, paymentDay: 15, isPaid: true, type: 'i_owe' },
        { id: 'd2', personName: 'Luis', amount: 500, monthlyPayment: 100, paymentDay: 15, isPaid: false, type: 'they_owe_me' },
      ],
      cards: [
        { id: 'k1', tipo: 'credit', banco: 'B', nombreTarjeta: 'Visa', fechaPago: '15', pagoMinimo: 50, saldoActual: 0 },
        { id: 'k2', tipo: 'debit', banco: 'B', nombreTarjeta: 'Debit', fechaPago: '15', pagoMinimo: 50, saldoActual: 100 },
      ],
    });

    await expect(service.runForDay()).resolves.toEqual({ created: 0 });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('uses the Havana calendar day: 02:00Z on May 1 is still April 30 in Havana', async () => {
    at(new Date('2026-05-01T02:00:00Z'));
    const { service, repo } = build({ loans: [{ ...loanDue, diaPago: 31 }] });

    await expect(service.runForDay()).resolves.toEqual({ created: 1 });
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ month: '2026-04' }));
  });

  it('keeps going for the rest of the houses when one house fails', async () => {
    at(APR_15);
    const { service, loansService, repo } = build({ houses: [{ id: 'h1' }, { id: 'h2' }], loans: [loanDue] });
    loansService.findByHouse.mockRejectedValueOnce(new Error('boom'));

    await expect(service.runForDay()).resolves.toEqual({ created: 1 });
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(loansService.findByHouse).toHaveBeenCalledWith('h2');
  });
});

describe('InstallmentRemindersService confirm / dismiss (S13)', () => {
  const pending = {
    id: 'c1',
    houseId: 'h1',
    obligationType: ObligationType.LOAN,
    obligationId: 'l1',
    month: '2026-04',
    label: 'Auto - Banco',
    amountLocal: 250,
    status: ConfirmationStatus.PENDING,
    confirmedAt: null,
    paymentReference: null,
  };

  it('confirm registers the payment once through the obligation service and stores the reference', async () => {
    const { service, repo, manager, loansService } = build();
    repo.findOne.mockResolvedValue({ ...pending });

    const result = await service.confirm('c1', 'h1');

    expect(loansService.registerPayment).toHaveBeenCalledTimes(1);
    expect(loansService.registerPayment).toHaveBeenCalledWith('l1', 'h1', 250, manager);
    expect(manager.save).toHaveBeenCalledWith(InstallmentConfirmation, expect.objectContaining({
      id: 'c1',
      status: ConfirmationStatus.CONFIRMED,
      paymentReference: expect.objectContaining({ type: 'loan', loanId: 'l1', amount: 250 }),
    }));
    expect(result).toMatchObject({
      id: 'c1',
      status: ConfirmationStatus.CONFIRMED,
      paymentReference: expect.objectContaining({ type: 'loan' }),
    });
    expect(result.confirmedAt).toBeInstanceOf(Date);
  });

  it('confirming twice returns the same stored result and never pays twice', async () => {
    const { service, repo, loansService } = build();
    const confirmed = {
      ...pending,
      status: ConfirmationStatus.CONFIRMED,
      confirmedAt: new Date('2026-04-15T14:00:00Z'),
      paymentReference: { type: 'loan', loanId: 'l1', amount: 250 },
    };
    repo.findOne.mockResolvedValue(confirmed);

    const again = await service.confirm('c1', 'h1');

    expect(loansService.registerPayment).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
    expect(again).toMatchObject({ status: ConfirmationStatus.CONFIRMED, paymentReference: confirmed.paymentReference });
  });

  it('confirm locks the reminder row inside a transaction and answers with the committed row', async () => {
    const { service, repo, manager, loansService } = build();
    const confirmed = {
      ...pending,
      status: ConfirmationStatus.CONFIRMED,
      confirmedAt: new Date('2026-04-15T14:00:00Z'),
      paymentReference: { type: 'loan', loanId: 'l1', amount: 250 },
    };
    repo.findOne.mockResolvedValue(confirmed);

    const result = await service.confirm('c1', 'h1');

    expect(repo.manager.transaction).toHaveBeenCalledTimes(1);
    expect(manager.findOne).toHaveBeenCalledWith(InstallmentConfirmation, {
      where: { id: 'c1', houseId: 'h1' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(loansService.registerPayment).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: ConfirmationStatus.CONFIRMED, paymentReference: confirmed.paymentReference });
  });

  it('leaves the row untouched when the payment fails inside the transaction (rollback, no manual revert)', async () => {
    const { service, repo, manager, loansService } = build();
    const row = { ...pending };
    repo.findOne.mockResolvedValue(row);
    loansService.registerPayment.mockRejectedValue(new BadRequestException('El crédito no tiene saldo pendiente'));

    await expect(service.confirm('c1', 'h1')).rejects.toBeInstanceOf(BadRequestException);

    expect(repo.update).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
    expect(row.status).toBe(ConfirmationStatus.PENDING);
  });

  it('dispatches a cuota confirmation to payInstallment', async () => {
    const { service, repo, manager, cuotasService } = build();
    repo.findOne.mockResolvedValue({ ...pending, obligationType: ObligationType.CUOTA, obligationId: 'q1', amountLocal: 120 });

    await service.confirm('c1', 'h1');

    expect(cuotasService.payInstallment).toHaveBeenCalledWith('q1', 'h1', manager);
    expect(cuotasService.payInstallment).toHaveBeenCalledTimes(1);
  });

  it('dispatches a fixed-abono debt confirmation to addPayment with the confirmation id (idempotent abono)', async () => {
    const { service, repo, manager, debtsService } = build();
    repo.findOne.mockResolvedValue({ ...pending, obligationType: ObligationType.DEBT, obligationId: 'd1', amountLocal: 100 });

    await service.confirm('c1', 'h1');

    expect(debtsService.registerFixedPayment).toHaveBeenCalledWith('d1', 'h1', {
      id: 'c1',
      amount: 100,
      note: expect.stringContaining('2026-04'),
    }, manager);
  });

  it('dispatches a card minimum confirmation to the card payment method', async () => {
    const { service, repo, manager, creditCardsService } = build();
    repo.findOne.mockResolvedValue({ ...pending, obligationType: ObligationType.CARD_MINIMUM, obligationId: 'k1', amountLocal: 50 });

    await service.confirm('c1', 'h1');

    expect(creditCardsService.registerPayment).toHaveBeenCalledWith('k1', 'h1', 50, manager);
  });

  it('dismiss marks the reminder dismissed and registers no payment', async () => {
    const { service, repo, manager, loansService } = build();
    repo.findOne.mockResolvedValue({ ...pending });

    const result = await service.dismiss('c1', 'h1');

    expect(manager.save).toHaveBeenCalledWith(
      InstallmentConfirmation,
      expect.objectContaining({ id: 'c1', status: ConfirmationStatus.DISMISSED }),
    );
    expect(loansService.registerPayment).not.toHaveBeenCalled();
    expect(result).toMatchObject({ id: 'c1', status: ConfirmationStatus.DISMISSED });
  });

  it('dismissing twice is idempotent and dismissing an already confirmed reminder conflicts', async () => {
    const { service, repo } = build();
    repo.findOne.mockResolvedValueOnce({ ...pending, status: ConfirmationStatus.DISMISSED });
    await expect(service.dismiss('c1', 'h1')).resolves.toMatchObject({ status: ConfirmationStatus.DISMISSED });

    repo.findOne.mockResolvedValueOnce({ ...pending, status: ConfirmationStatus.CONFIRMED });
    await expect(service.dismiss('c1', 'h1')).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses to confirm a dismissed reminder', async () => {
    const { service, repo, loansService } = build();
    repo.findOne.mockResolvedValue({ ...pending, status: ConfirmationStatus.DISMISSED });

    await expect(service.confirm('c1', 'h1')).rejects.toBeInstanceOf(ConflictException);
    expect(loansService.registerPayment).not.toHaveBeenCalled();
  });

  it('answers 404 for a reminder of another house or unknown id', async () => {
    const { service, manager } = build();
    manager.findOne.mockResolvedValue(null);
    await expect(service.confirm('c1', 'h1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.dismiss('c1', 'h1')).rejects.toBeInstanceOf(NotFoundException);
    expect(manager.findOne).toHaveBeenCalledWith(InstallmentConfirmation, {
      where: { id: 'c1', houseId: 'h1' },
      lock: { mode: 'pessimistic_write' },
    });
  });
});

describe('InstallmentRemindersService pending list and monthly total (S13)', () => {
  it('lists only the pending confirmations of the house', async () => {
    const { service, repo } = build();
    repo.find.mockResolvedValue([
      { id: 'c1', houseId: 'h1', obligationType: ObligationType.LOAN, obligationId: 'l1', month: '2026-04', label: 'Auto', amountLocal: '250.00', status: ConfirmationStatus.PENDING, confirmedAt: null, paymentReference: null, createdAt: new Date('2026-04-15T14:00:00Z') },
    ]);

    const rows = await service.findPending('h1', '2026-04');

    expect(repo.find).toHaveBeenCalledWith({
      where: { houseId: 'h1', status: ConfirmationStatus.PENDING, month: '2026-04' },
      order: { createdAt: 'DESC' },
    });
    expect(rows).toEqual([expect.objectContaining({ id: 'c1', amountLocal: 250, label: 'Auto' })]);
  });

  it('sums only confirmed cuota/loan/card reminders: debt abonos are already counted by summary', async () => {
    const { service, repo } = build();
    const rows = [
      { obligationType: ObligationType.LOAN, month: '2026-04', status: ConfirmationStatus.CONFIRMED, amountLocal: '250.00' },
      { obligationType: ObligationType.CUOTA, month: '2026-04', status: ConfirmationStatus.CONFIRMED, amountLocal: '120.50' },
      { obligationType: ObligationType.CARD_MINIMUM, month: '2026-04', status: ConfirmationStatus.CONFIRMED, amountLocal: '50.00' },
      { obligationType: ObligationType.DEBT, month: '2026-04', status: ConfirmationStatus.CONFIRMED, amountLocal: '100.00' },
      { obligationType: ObligationType.LOAN, month: '2026-04', status: ConfirmationStatus.PENDING, amountLocal: '999.00' },
      { obligationType: ObligationType.LOAN, month: '2026-04', status: ConfirmationStatus.DISMISSED, amountLocal: '888.00' },
    ];
    repo.find.mockImplementation(async ({ where }: any) => rows.filter((r) => r.month === where.month));

    await expect(service.sumConfirmedForMonth('h1', '2026-04')).resolves.toBe(420.5);
    await expect(service.sumConfirmedForMonth('h1', '2026-05')).resolves.toBe(0);
    expect(repo.find).toHaveBeenCalledWith({ where: { houseId: 'h1', month: '2026-04' } });
  });
});
