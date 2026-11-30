import { Controller, Delete, INestApplication, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BridgeError, type Actor, type BridgeServer, type QuotaSnapshot } from '@nebulr-group/bridge-auth-core/server';
import { BridgeAuthGuard, BridgeQuotaInterceptor, BridgeQuotaService, BridgeService, RequireQuota, SyncQuota } from '../src';
import { BRIDGE_OPTIONS, BRIDGE_SERVER } from '../src/options';

/**
 * TBP-989: requests close together never get past a plan limit. Billing is stood in for by a small fake that keeps
 * Billing's rules (microservices/billing/src/usage.ts): a hold is refused when what is used plus what is held is at the
 * limit; confirming a counter's hold counts it in the same step; a gauge's level changes only by a level Billing is told
 * (a report, sent in a batch a moment later, or the level a confirm carries), and a newer level always wins.
 */

const LIMIT = 3;
const actor: Actor = { kind: 'person', id: 'usr-1', personId: 'usr-1', workspaceId: 'ws-1', sessionId: 's-1', appId: 'app-1', standing: 'active' };

/** What the app has made: the count a gauge's `current` reads. */
let made: string[] = [];
/** TBP-991: a delete's count, read and then slow to come back, as a database's answer can be. */
let deleteCounted = false;
let deleteGate: Promise<void> = Promise.resolve();
let deleteDelayMs: () => number = () => 0;

@Controller()
class Burst {
  @Post('tickets')
  @RequireQuota('tickets', { current: () => made.length })
  async create() {
    // The work takes a moment, as a database write does.
    await new Promise((resolve) => setImmediate(resolve));
    made.push('ticket');
    return { ok: true, n: made.length };
  }

  @Delete('tickets')
  @SyncQuota('tickets', {
    current: async () => {
      const n = made.length;
      deleteCounted = true;
      await deleteGate;
      await new Promise((resolve) => setTimeout(resolve, deleteDelayMs()));
      return n;
    },
  })
  async remove() {
    await new Promise((resolve) => setImmediate(resolve));
    made.pop();
    return { ok: true, n: made.length };
  }

  @Post('exports')
  @RequireQuota('exports')
  async runExport() {
    await new Promise((resolve) => setImmediate(resolve));
    return { ok: true };
  }
}

/** Billing's rules for one workspace, in memory. `batchMs`: how long a reported level takes to land, as auth-core's batch does. */
function fakeBilling(options: { batchMs: number; refuseLevelOnConfirm?: boolean; olderClient?: boolean }) {
  const kinds: Record<string, 'gauge' | 'counter'> = { tickets: 'gauge', exports: 'counter' };
  const level: Record<string, { value: number; at: number }> = {};
  const total: Record<string, number> = {};
  const open = new Map<string, { metric: string }>();
  let next = 0;
  const used = (metric: string) => (kinds[metric] === 'gauge' ? (level[metric]?.value ?? 0) : (total[metric] ?? 0));
  const setLevel = (metric: string, value: number, at: number) => {
    const kept = level[metric];
    // Billing keeps the level counted last; of two counted at the same moment, the higher.
    if (kept === undefined || kept.at < at || (kept.at === at && kept.value < value)) level[metric] = { value, at };
  };
  const timers = new Set<NodeJS.Timeout>();
  const usage = {
    async hold(_actor: Actor, metric: string) {
      const inUse = used(metric) + [...open.values()].filter((each) => each.metric === metric).length;
      if (inUse + 1 > LIMIT) {
        throw new BridgeError('plan-required', `Your plan allows ${LIMIT} ${metric}; ${inUse} are in use.`, { status: 402, code: 'limit-reached', quota: { metric, limit: LIMIT, used: inUse } });
      }
      const id = `h-${String(++next)}`;
      open.set(id, { metric });
      return {
        id,
        metric,
        limit: LIMIT,
        used: inUse,
        expiresInSeconds: 120,
        confirm: async (confirmOptions?: { level?: number; countedAt?: Date }) => {
          await new Promise((resolve) => setImmediate(resolve));
          if (confirmOptions?.level !== undefined && options.refuseLevelOnConfirm === true) {
            throw new BridgeError('forbidden', 'This call may not change level, time.', { status: 403, code: 'field-not-writable' });
          }
          // An auth-core from before sends no level and answers nothing.
          const sent = options.olderClient === true ? undefined : confirmOptions;
          const answer = (level: number | null) => (options.olderClient === true ? undefined : { level });
          if (!open.delete(id)) return answer(null);
          if (kinds[metric] === 'counter') {
            total[metric] = (total[metric] ?? 0) + 1;
            return answer(null);
          }
          if (sent?.level === undefined) return answer(null);
          setLevel(metric, sent.level, (sent.countedAt ?? new Date()).getTime());
          return answer(level[metric]!.value);
        },
        giveBack: async () => {
          open.delete(id);
        },
      };
    },
    set(_actor: Actor, metric: string, value: number, setOptions?: { countedAt?: Date }) {
      // auth-core stamps a level with when it was counted, or else with when it was handed over.
      const at = setOptions?.countedAt?.getTime() ?? Date.now();
      const timer = setTimeout(() => {
        timers.delete(timer);
        setLevel(metric, value, at);
      }, options.batchMs);
      timers.add(timer);
    },
    count: jest.fn(),
    async quota(_actor: Actor, metric: string): Promise<QuotaSnapshot | null> {
      const value = used(metric);
      return { metric, used: value, limit: LIMIT, remaining: LIMIT - value, policy: 'hard', kind: kinds[metric] ?? 'counter', warningLevel: null } as unknown as QuotaSnapshot;
    },
  };
  return { usage, used, stop: () => timers.forEach((timer) => clearTimeout(timer)) };
}

describe('TBP-989: requests close together never get past a plan limit', () => {
  let app: INestApplication;
  let billing: ReturnType<typeof fakeBilling>;

  const start = async (options: Parameters<typeof fakeBilling>[0]) => {
    made = [];
    deleteCounted = false;
    deleteGate = Promise.resolve();
    deleteDelayMs = () => 0;
    billing = fakeBilling(options);
    const server = { check: async () => ({ ok: true, actor }), close: async () => undefined, flags: { forRequest: async () => ({}) }, usage: billing.usage } as unknown as BridgeServer;
    const moduleRef = await Test.createTestingModule({
      controllers: [Burst],
      providers: [
        BridgeService,
        BridgeQuotaService,
        BridgeQuotaInterceptor,
        BridgeAuthGuard,
        { provide: BRIDGE_OPTIONS, useValue: {} },
        { provide: BRIDGE_SERVER, useValue: server },
        { provide: APP_GUARD, useExisting: BridgeAuthGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  };

  afterEach(async () => {
    billing.stop();
    await app.close();
  });

  const post = (path: string) => request(app.getHttpServer()).post(path).set('authorization', 'Bearer a.b.c');
  const statuses = (answers: { status: number }[]) => answers.map((answer) => answer.status).sort();
  const expectExactlyTheLimit = (answers: { status: number; body: { code?: string } }[]) => {
    expect(statuses(answers)).toEqual([...Array<number>(LIMIT).fill(201), ...Array<number>(answers.length - LIMIT).fill(402)]);
    for (const refused of answers.filter((answer) => answer.status === 402)) expect(refused.body.code).toBe('QUOTA_EXCEEDED');
  };
  const oneAfterAnother = async (path: string, n: number) => {
    const answers: request.Response[] = [];
    for (let i = 0; i < n; i++) answers.push(await post(path));
    return answers;
  };

  describe('a gauge with `current`', () => {
    it('8 parallel requests against a limit of 3: exactly 3 succeed, the rest get 402 QUOTA_EXCEEDED', async () => {
      await start({ batchMs: 200 });
      const answers = await Promise.all(Array.from({ length: 8 }, () => post('/tickets')));
      expectExactlyTheLimit(answers);
      expect(made).toHaveLength(LIMIT);
    });

    it('6 requests one right after another, faster than the batched report: exactly 3 succeed', async () => {
      await start({ batchMs: 200 });
      const answers = await oneAfterAnother('/tickets', 6);
      expectExactlyTheLimit(answers);
      expect(made).toHaveLength(LIMIT);
      // The level is Billing's at once, when each request ends: not a moment later, when a batch lands.
      expect(billing.used('tickets')).toBe(LIMIT);
    });

    it('two waves of parallel requests, the second while the first is still being reported: never past the limit', async () => {
      await start({ batchMs: 200 });
      const first = await Promise.all(Array.from({ length: 2 }, () => post('/tickets')));
      const second = await Promise.all(Array.from({ length: 4 }, () => post('/tickets')));
      expectExactlyTheLimit([...first, ...second]);
      expect(made).toHaveLength(LIMIT);
    });

    it('a Bridge that does not take the level with a confirm (an older server): confirmed plainly, and the level reported as before', async () => {
      await start({ batchMs: 0, refuseLevelOnConfirm: true });
      const answer = await post('/tickets');
      expect(answer.status).toBe(201);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(billing.used('tickets')).toBe(1);
    });
  });

  it('an auth-core from before, whose confirm carries no level: the level is still reported, from the batch', async () => {
    await start({ batchMs: 0, olderClient: true });
    expect((await post('/tickets')).status).toBe(201);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(billing.used('tickets')).toBe(1);
  });

  describe('TBP-991: after a delete, the gauge never reads lower than what exists', () => {
    const del = (path: string) => request(app.getHttpServer()).delete(path).set('authorization', 'Bearer a.b.c');
    const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

    it('a delete counted before a create but reported after it: its older, lower count never replaces the newer level', async () => {
      await start({ batchMs: 0 });
      expect(statuses(await oneAfterAnother('/tickets', 2))).toEqual([201, 201]);
      // The delete counts what is left (1) and its answer is slow to come back.
      let open!: () => void;
      deleteGate = new Promise((resolve) => (open = resolve));
      const deleting = del('/tickets').then((answer) => answer);
      while (!deleteCounted) await new Promise((resolve) => setImmediate(resolve));
      // Meanwhile a create takes the free unit: 2 exist, and the gauge says 2.
      expect((await post('/tickets')).status).toBe(201);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open();
      expect((await deleting).status).toBe(200);
      await settled();
      expect(made).toHaveLength(2);
      expect(billing.used('tickets')).toBe(2);
      // So two at once: only one fits.
      expect(statuses(await Promise.all([post('/tickets'), post('/tickets')]))).toEqual([201, 402]);
      expect(made).toHaveLength(LIMIT);
    });

    it('rounds of creates and deletes in parallel: never more exist than the limit, and the gauge never reads lower than what exists', async () => {
      await start({ batchMs: 0 });
      let seed = 7;
      deleteDelayMs = () => (seed = (seed * 31 + 11) % 17) % 6;
      for (let round = 0; round < 12; round++) {
        await Promise.all([post('/tickets'), del('/tickets'), post('/tickets'), post('/tickets'), del('/tickets'), post('/tickets')]);
        await settled();
        expect(made.length).toBeLessThanOrEqual(LIMIT);
        expect(billing.used('tickets')).toBeGreaterThanOrEqual(made.length);
      }
    });
  });

  describe('a counter', () => {
    it('8 parallel requests against a limit of 3: exactly 3 succeed, the rest get 402 QUOTA_EXCEEDED', async () => {
      await start({ batchMs: 200 });
      const answers = await Promise.all(Array.from({ length: 8 }, () => post('/exports')));
      expectExactlyTheLimit(answers);
      expect(billing.used('exports')).toBe(LIMIT);
    });

    it('6 requests one right after another: exactly 3 succeed', async () => {
      await start({ batchMs: 200 });
      expectExactlyTheLimit(await oneAfterAnother('/exports', 6));
      expect(billing.used('exports')).toBe(LIMIT);
    });
  });
});
