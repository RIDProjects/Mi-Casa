import { NetWorthService } from './net-worth.service';

describe('NetWorthService snapshot month (app timezone)', () => {
  const originalTz = process.env.APP_TIMEZONE;
  afterEach(() => {
    jest.useRealTimers();
    if (originalTz === undefined) delete process.env.APP_TIMEZONE;
    else process.env.APP_TIMEZONE = originalTz;
  });

  it('uses the app timezone helper, not the server clock (APP_TIMEZONE=UTC)', async () => {
    process.env.APP_TIMEZONE = 'UTC';
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    const { service, snapshotRepo } = build();

    await service.saveSnapshot('house-1', 1000, 250);

    expect(snapshotRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ snapshotDate: '2026-12-01' }),
    );
  });

  function build() {
    const assetRepo = { find: jest.fn().mockResolvedValue([]) } as any;
    const snapshotRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => x),
      find: jest.fn().mockResolvedValue([]),
    } as any;
    return { service: new NetWorthService(assetRepo, snapshotRepo), snapshotRepo };
  }

  it('stores the snapshot under the Havana month at 2026-12-01T02:00Z (Nov 30 in Havana)', async () => {
    // 2026-12-01T02:00Z is Nov 30 21:00 in America/Havana.
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    const { service, snapshotRepo } = build();

    await service.saveSnapshot('house-1', 1000, 250);

    expect(snapshotRepo.findOne).toHaveBeenCalledWith({
      where: { house: { id: 'house-1' }, snapshotDate: '2026-11-01' },
    });
    expect(snapshotRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ snapshotDate: '2026-11-01', totalAssets: 1000, totalLiabilities: 250, netWorth: 750 }),
    );
  });

  it('still updates the existing snapshot of the Havana month', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    const { service, snapshotRepo } = build();
    const existing = { id: 's1', snapshotDate: '2026-11-01', totalAssets: 1, totalLiabilities: 1, netWorth: 0 };
    snapshotRepo.findOne.mockResolvedValue(existing);

    await service.saveSnapshot('house-1', 500, 100);

    expect(snapshotRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 's1', snapshotDate: '2026-11-01', netWorth: 400 }),
    );
    expect(snapshotRepo.create).not.toHaveBeenCalled();
  });
});
