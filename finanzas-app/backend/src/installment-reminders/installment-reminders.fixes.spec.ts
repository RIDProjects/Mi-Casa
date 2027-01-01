import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { InstallmentRemindersService } from './installment-reminders.service';
import { InstallmentRemindersController } from './installment-reminders.controller';
import {
  ConfirmationStatus,
  InstallmentConfirmation,
  ObligationType,
} from '../database/entities/installment-confirmation.entity';

// 2026-04-15 10:00 in America/Havana (UTC-4 in April).
const APR_15 = new Date('2026-04-15T14:00:00Z');
const APR_1 = new Date('2026-04-01T14:00:00Z');
const APR_14 = new Date('2026-04-14T14:00:00Z');
const APR_16 = new Date('2026-04-16T14:00:00Z');
const MAY_15 = new Date('2026-05-15T14:00:00Z');

const admin = { house: { id: 'h1' }, roles: [{ name: 'admin', permissions: [] }] };
const userWith = (...perms: Array<[string, string]>) => ({
  house: { id: 'h1' },
  roles: [{ name: 'custom', permissions: perms.map(([module, action]) => ({ module, action })) }],
});

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function buildService(overrides: {
  houses?: any[];
  cuotas?: any[];
  loans?: any[];
  debts?: any[];
  cards?: any[];
} = {}) {
  const state: { row: any } = { row: null };
  const manager: any = {
    findOne: jest.fn(async () => (state.row ? { ...state.row } : null)),
    save: jest.fn(async (_entity: any, row: any) => {
      state.row = { ...state.row, ...row };
      return state.row;
    }),
    create: jest.fn((_entity: any, row: any) => row),
  };
  const repo: any = {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(async () => (state.row ? { ...state.row } : null)),
    create: jest.fn((x: any) => x),
    save: jest.fn(async (x: any) => ({ id: 'c1', ...x })),
    update: jest.fn(async (criteria: any, patch: any) => {
      if (!state.row) return { affected: 0 };
      if (criteria?.status && state.row.status !== criteria.status) return { affected: 0 };
      if (criteria?.paymentReference === null && state.row.paymentReference != null) return { affected: 0 };
      state.row = { ...state.row, ...patch };
      return { affected: 1 };
    }),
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
  return { service, repo, manager, state, housesRepo, cuotasService, loansService, debtsService, creditCardsService, inAppNotifications };
}

const pendingLoan = {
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
const loanDue = { id: 'l1', tipo: 'Auto', institucion: 'Banco', cuotaMensual: 250, deudaActual: 1000, diaPago: 15 };

describe('S13 verifier fixes: atomic confirmation (defects 1 and 2)', () => {
  it('confirm runs the claim, obligation balance change and paymentReference in one locked transaction', async () => {
    const { service, repo, manager, state, loansService } = buildService();
    state.row = { ...pendingLoan };

    const result = await (service as any).confirm('c1', 'h1', admin);

    expect(repo.manager.transaction).toHaveBeenCalledTimes(1);
    expect(manager.findOne).toHaveBeenCalledWith(
      InstallmentConfirmation,
      expect.objectContaining({
        where: { id: 'c1', houseId: 'h1' },
        lock: { mode: 'pessimistic_write' },
      }),
    );
    expect(loansService.registerPayment).toHaveBeenCalledWith('l1', 'h1', 250, manager);
    expect(manager.save).toHaveBeenCalledWith(
      InstallmentConfirmation,
      expect.objectContaining({
        status: ConfirmationStatus.CONFIRMED,
        paymentReference: expect.objectContaining({ type: 'loan', loanId: 'l1', amount: 250 }),
      }),
    );
    expect(result).toMatchObject({ status: ConfirmationStatus.CONFIRMED });
  });

  it('rolls back the balance change when the transaction fails before commit (reminder stays pending)', async () => {
    const { service, repo, manager, state, loansService } = buildService();
    state.row = { ...pendingLoan };
    let loanBalance = 1000;
    loansService.registerPayment.mockImplementation(async (_id: string, _houseId: string, amount: number) => {
      loanBalance -= amount;
      throw new Error('boom after balance change');
    });
    repo.manager.transaction.mockImplementation(async (cb: any) => {
      const rowSnapshot = { ...state.row };
      const balanceSnapshot = loanBalance;
      try {
        return await cb(manager);
      } catch (error) {
        state.row = rowSnapshot;
        loanBalance = balanceSnapshot;
        throw error;
      }
    });

    await expect((service as any).confirm('c1', 'h1', admin)).rejects.toThrow('boom after balance change');

    expect(loanBalance).toBe(1000);
    expect(state.row.status).toBe(ConfirmationStatus.PENDING);
    expect(state.row.paymentReference).toBeNull();
  });

  it('a second request while the first is in flight waits for the commit and returns the same paymentReference', async () => {
    const { service, repo, manager, state, loansService } = buildService();
    state.row = { ...pendingLoan };
    const started = deferred();
    const gate = deferred();
    let payments = 0;
    let tail: Promise<any> = Promise.resolve();
    repo.manager.transaction.mockImplementation((cb: any) => {
      const run = tail.then(() => cb(manager));
      tail = run.then(() => undefined, () => undefined);
      return run;
    });
    loansService.registerPayment.mockImplementation(async (_id: string, _houseId: string, amount: number) => {
      payments++;
      started.resolve();
      await gate.promise;
      return { loan: { id: 'l1', deudaActual: 1000 - amount }, amount };
    });

    const first = (service as any).confirm('c1', 'h1', admin);
    await started.promise;
    const second = (service as any).confirm('c1', 'h1', admin);
    await Promise.resolve();
    gate.resolve();

    const [r1, r2] = await Promise.all([first, second]);
    expect(payments).toBe(1);
    expect(r1.status).toBe(ConfirmationStatus.CONFIRMED);
    expect(r2.status).toBe(ConfirmationStatus.CONFIRMED);
    expect(r2.paymentReference).toEqual(expect.objectContaining({ type: 'loan', loanId: 'l1', amount: 250 }));
  });
});

describe('S13 verifier fixes: permission guard (defect 3)', () => {
  function buildController() {
    const service: any = {
      findPending: jest.fn().mockResolvedValue([]),
      confirm: jest.fn().mockResolvedValue({ id: 'c1' }),
      dismiss: jest.fn().mockResolvedValue({ id: 'c1' }),
      getObligationType: jest.fn().mockResolvedValue(ObligationType.LOAN),
    };
    return { controller: new InstallmentRemindersController(service), service };
  }

  it('GET pending requires view permission on at least one obligation resource', async () => {
    const { controller, service } = buildController();
    const none = userWith(['roles', 'view']);

    await expect(controller.findPending({ user: { ...none, house: { id: 'h1' } } })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(service.findPending).not.toHaveBeenCalled();

    // catalog resource mapped for cuotas/loans/card minimums is debts (and purchases for cuotas)
    await expect(
      controller.findPending({ user: { house: { id: 'h1' }, roles: [{ name: 'r', permissions: [{ module: 'debts', action: 'view' }] }] } }),
    ).resolves.toEqual([]);
    await expect(
      controller.findPending({ user: { house: { id: 'h1' }, roles: [{ name: 'r', permissions: [{ module: 'purchases', action: 'view' }] }] } }),
    ).resolves.toEqual([]);
  });

  it('confirm requires edit on the obligation resource (with catalog mapping) and rejects view-only', async () => {
    const { controller, service } = buildController();

    await expect(
      controller.confirm('c1', { user: userWith(['debts', 'view']) }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.confirm).not.toHaveBeenCalled();

    await expect(controller.confirm('c1', { user: userWith(['debts', 'edit']) })).resolves.toEqual({ id: 'c1' });
    expect(service.confirm).toHaveBeenCalledWith('c1', 'h1', expect.objectContaining({ roles: expect.any(Array) }));
  });

  it('maps cuotas to purchases: edit on purchases confirms a cuota, edit on debts does not', async () => {
    const { controller, service } = buildController();
    service.getObligationType.mockResolvedValue(ObligationType.CUOTA);

    await expect(
      controller.confirm('c1', { user: userWith(['debts', 'edit']) }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.confirm('c1', { user: userWith(['purchases', 'edit']) })).resolves.toEqual({ id: 'c1' });
  });
});

describe('S13 verifier fixes: still due re-check (defect 4)', () => {
  it('marks the reminder dismissed without paying when the obligation is no longer due', async () => {
    const { service, manager, state, loansService } = buildService();
    state.row = { ...pendingLoan };
    loansService.isDueForMonth.mockResolvedValue(false);

    const result = await (service as any).confirm('c1', 'h1', admin);

    expect(loansService.isDueForMonth).toHaveBeenCalledWith('l1', 'h1', '2026-04', manager);
    expect(loansService.registerPayment).not.toHaveBeenCalled();
    expect(manager.save).toHaveBeenCalledWith(
      InstallmentConfirmation,
      expect.objectContaining({ status: ConfirmationStatus.DISMISSED, paymentReference: null }),
    );
    expect(result).toMatchObject({ status: ConfirmationStatus.DISMISSED, message: expect.any(String) });
    expect(result.paymentReference).toBeNull();
  });

  it('cuota is due for month only while paidInstallments has not advanced past that month', async () => {
    const repo: any = { findOne: jest.fn() };
    const { CuotasService } = require('../cuotas/cuotas.service');
    const service = new CuotasService(repo);
    repo.findOne.mockResolvedValue({ id: 'q1', startDate: '2026-01-15', paidInstallments: 3, totalInstallments: 6 });
    expect(await (service as any).isDueForMonth('q1', 'h1', '2026-04')).toBe(true);
    repo.findOne.mockResolvedValue({ id: 'q1', startDate: '2026-01-15', paidInstallments: 4, totalInstallments: 6 });
    expect(await (service as any).isDueForMonth('q1', 'h1', '2026-04')).toBe(false);
    repo.findOne.mockResolvedValue({ id: 'q1', startDate: '2026-01-15', paidInstallments: 6, totalInstallments: 6 });
    expect(await (service as any).isDueForMonth('q1', 'h1', '2026-04')).toBe(false);
  });
});

describe('S13 verifier fixes: daily job recovery and due dates (defects 5, 6, 7, 8)', () => {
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

  it('reminds a cuota on the current month date computed from startDate day, not a stale nextPaymentDate', async () => {
    at(MAY_15);
    const { service, repo } = buildService({
      cuotas: [{
        id: 'q1',
        description: 'Nevera',
        installmentAmount: 120,
        startDate: '2026-01-15',
        nextPaymentDate: '2026-02-15',
        paidInstallments: 1,
        totalInstallments: 6,
        isCompleted: false,
      }],
    });

    await expect(service.runForDay()).resolves.toEqual({ created: 1 });
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({
      obligationType: ObligationType.CUOTA,
      obligationId: 'q1',
      month: '2026-05',
    }));
  });

  it('reminds a dismissed/ignored cuota again the next month while installments remain', async () => {
    const cuota = {
      id: 'q1',
      description: 'Nevera',
      installmentAmount: 120,
      startDate: '2026-01-15',
      nextPaymentDate: '2026-02-15',
      paidInstallments: 1,
      totalInstallments: 6,
      isCompleted: false,
    };
    const stored = new Set<string>();
    const { service, repo } = buildService({ cuotas: [cuota] });
    repo.save.mockImplementation(async (row: any) => {
      const key = `${row.obligationType}|${row.obligationId}|${row.month}`;
      if (stored.has(key)) throw { code: '23505' };
      stored.add(key);
      return { id: `c-${row.month}`, ...row };
    });

    at(APR_15);
    await expect(service.runForDay()).resolves.toEqual({ created: 1 });
    at(MAY_15);
    await expect(service.runForDay()).resolves.toEqual({ created: 1 });
    expect([...stored].sort()).toEqual(['cuota|q1|2026-04', 'cuota|q1|2026-05']);
  });

  it('skips a loan without an explicit payment day instead of defaulting to day 1', async () => {
    at(APR_1);
    const { service, repo, inAppNotifications } = buildService({
      loans: [{ id: 'l1', tipo: 'Auto', institucion: 'Banco', cuotaMensual: 250, deudaActual: 1000 }],
    });

    await expect(service.runForDay()).resolves.toEqual({ created: 0 });
    expect(repo.save).not.toHaveBeenCalled();
    expect(inAppNotifications.create).not.toHaveBeenCalled();
  });

  it('creates missing notifications for pending rows of the month idempotently (crash between row and notification)', async () => {
    at(APR_15);
    const pendingRow = {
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
    const { service, repo, inAppNotifications } = buildService({ loans: [loanDue] });
    repo.save.mockRejectedValue({ code: '23505' });
    repo.findOne.mockResolvedValue(pendingRow);
    repo.find.mockResolvedValue([pendingRow]);
    inAppNotifications.createIfNotRecent.mockResolvedValue({ id: 'n1' });

    await expect(service.runForDay()).resolves.toEqual({ created: 0 });
    expect(inAppNotifications.createIfNotRecent).toHaveBeenCalledWith(
      'h1',
      expect.objectContaining({ type: 'installment_reminder_loan_l1_2026-04' }),
      expect.any(Number),
      { includeRead: true },
    );
    expect(inAppNotifications.create).not.toHaveBeenCalled();
  });

  it('recovers a missed due day earlier in the current Havana month when there is no row yet', async () => {
    at(APR_16);
    const { service, repo, inAppNotifications } = buildService({ loans: [loanDue] });

    await expect(service.runForDay()).resolves.toEqual({ created: 1 });
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({
      obligationType: ObligationType.LOAN,
      obligationId: 'l1',
      month: '2026-04',
    }));
    expect(inAppNotifications.create).toHaveBeenCalledWith('h1', expect.objectContaining({
      type: 'installment_reminder_loan_l1_2026-04',
    }));
  });

  it('does not create a reminder for an obligation whose due day is later this month or in another month', async () => {
    at(APR_14);
    const { service, repo } = buildService({ loans: [{ ...loanDue, diaPago: 15 }] });
    await expect(service.runForDay()).resolves.toEqual({ created: 0 });

    at(new Date('2026-04-20T14:00:00Z'));
    const later = buildService({ loans: [{ ...loanDue, diaPago: 25 }] });
    await expect(later.service.runForDay()).resolves.toEqual({ created: 0 });
    expect(repo.save).not.toHaveBeenCalled();
    expect(later.repo.save).not.toHaveBeenCalled();
  });
});

describe('S13 verifier fixes: obligation transactional variants and due checks (triangulation)', () => {
  it('cuota payInstallment and loan/card registerPayment use the passed EntityManager', async () => {
    const { CuotasService } = require('../cuotas/cuotas.service');
    const { LoansService } = require('../loans/loans.service');
    const { CreditCardsService } = require('../credit-cards/credit-cards.service');
    const { Cuota } = require('../database/entities/cuota.entity');
    const { Loan } = require('../database/entities/loan.entity');
    const { CreditCard } = require('../database/entities/credit-card.entity');
    const manager: any = {
      findOne: jest.fn(),
      save: jest.fn(async (_entity: any, row: any) => row),
    };

    const cuotaRepo: any = { findOne: jest.fn(), save: jest.fn() };
    const cuotaService = new CuotasService(cuotaRepo);
    manager.findOne.mockResolvedValueOnce({ id: 'q1', startDate: '2026-01-15', paidInstallments: 3, totalInstallments: 6, installmentAmount: 100 });
    const cuota = await cuotaService.payInstallment('q1', 'h1', manager);
    expect(manager.findOne).toHaveBeenCalledWith(Cuota, expect.objectContaining({ where: { id: 'q1', house: { id: 'h1' } } }));
    expect(manager.save).toHaveBeenCalledWith(Cuota, expect.objectContaining({ paidInstallments: 4 }));
    expect(cuotaRepo.findOne).not.toHaveBeenCalled();
    expect(cuotaRepo.save).not.toHaveBeenCalled();

    const loanRepo: any = { findOne: jest.fn(), save: jest.fn() };
    const loanService = new LoansService(loanRepo);
    manager.findOne.mockResolvedValueOnce({ id: 'l1', currentDebt: 500, initialDebt: 1000 });
    await loanService.registerPayment('l1', 'h1', 250, manager);
    expect(manager.save).toHaveBeenCalledWith(Loan, expect.objectContaining({ currentDebt: 250 }));
    expect(loanRepo.save).not.toHaveBeenCalled();

    const cardRepo: any = { findOne: jest.fn(), save: jest.fn() };
    const cardService = new CreditCardsService(cardRepo);
    manager.findOne.mockResolvedValueOnce({ id: 'k1', currentBalance: 500, creditLimit: 1000, cardType: 'credit', paymentType: 'minimum' });
    await cardService.registerPayment('k1', 'h1', 50, manager);
    expect(manager.save).toHaveBeenCalledWith(CreditCard, expect.objectContaining({ currentBalance: 450 }));
    expect(cardRepo.save).not.toHaveBeenCalled();
  });

  it('loan, card and debt due checks reflect remaining balance/status', async () => {
    const { LoansService } = require('../loans/loans.service');
    const { CreditCardsService } = require('../credit-cards/credit-cards.service');
    const { DebtsService } = require('../debts/debts.service');

    const loanRepo: any = { findOne: jest.fn() };
    const loanService = new LoansService(loanRepo);
    loanRepo.findOne.mockResolvedValue({ id: 'l1', currentDebt: 0 });
    expect(await loanService.isDueForMonth('l1', 'h1', '2026-04')).toBe(false);
    loanRepo.findOne.mockResolvedValue({ id: 'l1', currentDebt: '0.01' });
    expect(await loanService.isDueForMonth('l1', 'h1', '2026-04')).toBe(true);

    const cardRepo: any = { findOne: jest.fn() };
    const cardService = new CreditCardsService(cardRepo);
    cardRepo.findOne.mockResolvedValue({ id: 'k1', cardType: 'credit', currentBalance: 0 });
    expect(await cardService.isDueForMonth('k1', 'h1', '2026-04')).toBe(false);
    cardRepo.findOne.mockResolvedValue({ id: 'k1', cardType: 'debit', currentBalance: 100 });
    expect(await cardService.isDueForMonth('k1', 'h1', '2026-04')).toBe(false);
    cardRepo.findOne.mockResolvedValue({ id: 'k1', cardType: 'credit', currentBalance: 100 });
    expect(await cardService.isDueForMonth('k1', 'h1', '2026-04')).toBe(true);

    const debtRepo: any = { findOne: jest.fn(), manager: {} };
    const debtService = new DebtsService(debtRepo);
    debtRepo.findOne.mockResolvedValue({ id: 'd1', isPaid: true, type: 'i_owe', amount: 100 });
    expect(await debtService.isDueForMonth('d1', 'h1', '2026-04')).toBe(false);
    debtRepo.findOne.mockResolvedValue({ id: 'd1', isPaid: false, type: 'they_owe_me', amount: 100 });
    expect(await debtService.isDueForMonth('d1', 'h1', '2026-04')).toBe(false);
    debtRepo.findOne.mockResolvedValue({ id: 'd1', isPaid: false, type: 'i_owe', amount: 0 });
    expect(await debtService.isDueForMonth('d1', 'h1', '2026-04')).toBe(false);
    debtRepo.findOne.mockResolvedValue({ id: 'd1', isPaid: false, type: 'i_owe', amount: 100 });
    expect(await debtService.isDueForMonth('d1', 'h1', '2026-04')).toBe(true);
  });

  it('debt registerFixedPayment with a manager joins that transaction instead of opening a nested one', async () => {
    const { DebtsService } = require('../debts/debts.service');
    const { Debt } = require('../database/entities/debt.entity');
    const { DebtPayment } = require('../database/entities/debt-payment.entity');
    const debt: any = { id: 'd1', amount: 500, isPaid: false, house: { id: 'h1' } };
    const manager: any = {
      findOne: jest.fn(async (entity: any) => (entity === Debt ? debt : null)),
      create: jest.fn((_e: any, row: any) => row),
      save: jest.fn(async (entity: any, row: any) => (entity === DebtPayment ? { id: row.id, ...row } : row)),
    };
    const debtRepo: any = {
      findOne: jest.fn().mockResolvedValue(debt),
      manager: { transaction: jest.fn() },
    };
    const paymentRepo: any = { findOne: jest.fn().mockResolvedValue(null) };
    const service = new DebtsService(debtRepo, paymentRepo);

    const result = await service.registerFixedPayment('d1', 'h1', { id: 'conf-1', amount: 100, note: 'fijo' }, manager);

    expect(debtRepo.manager.transaction).not.toHaveBeenCalled();
    expect(result.payment).toMatchObject({ id: 'conf-1', amount: 100 });
    expect(Number(result.debt.amount)).toBe(400);
    expect(manager.save).toHaveBeenCalledWith(Debt, expect.objectContaining({ amount: 400 }));
  });
});
