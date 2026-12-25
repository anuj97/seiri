import fs from 'node:fs';
import path from 'node:path';
import type { QuotaEstimate, QuotaStatus } from '@seiri/shared';

export const YOUTUBE_DAILY_SEARCH_CALL_LIMIT = 100;
export const YOUTUBE_DAILY_GENERAL_UNIT_LIMIT = 10_000;
export const YOUTUBE_SAFE_GENERAL_UNIT_CAP = 9_500;
export const YOUTUBE_SAFE_SEARCH_CALL_CAP = 95;

export const YOUTUBE_COST_READ = 1;
export const YOUTUBE_COST_WRITE = 50;
export const YOUTUBE_COST_SEARCH = 100;

export interface QuotaLedgerFile {
  datePt: string;
  searchCallsUsed: number;
  generalUnitsUsed: number;
}

/**
 * Formats a Date into YYYY-MM-DD in America/Los_Angeles (Pacific Time),
 * matching YouTube Data API v3's midnight PT quota reset schedule.
 */
export function getPacificDateKey(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

/**
 * Estimates the next midnight Pacific Time ISO timestamp.
 */
export function getNextPacificMidnightIso(now: Date = new Date()): string {
  const currentKey = getPacificDateKey(now);
  let probe = new Date(now.getTime() + 60 * 60 * 1000);
  // Step hour by hour up to 26 hours (handles DST transitions accurately)
  for (let i = 0; i < 26; i += 1) {
    if (getPacificDateKey(probe) !== currentKey) {
      // Binary/minute refine down to exact midnight boundary
      let low = probe.getTime() - 60 * 60 * 1000;
      let high = probe.getTime();
      while (high - low > 60_000) {
        const mid = Math.floor((low + high) / 2);
        if (getPacificDateKey(new Date(mid)) === currentKey) {
          low = mid;
        } else {
          high = mid;
        }
      }
      return new Date(high).toISOString();
    }
    probe = new Date(probe.getTime() + 60 * 60 * 1000);
  }
  return new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
}

export class QuotaLedger {
  private readonly filePath: string | null;
  private readonly searchLimit: number;
  private readonly generalLimit: number;
  private state: QuotaLedgerFile;
  private dirty = false;

  constructor(
    dataDir: string | null,
    searchLimit = YOUTUBE_DAILY_SEARCH_CALL_LIMIT,
    generalLimit = YOUTUBE_DAILY_GENERAL_UNIT_LIMIT,
    initialState?: Partial<QuotaLedgerFile> | null,
  ) {
    this.filePath = dataDir ? path.join(dataDir, 'quota.json') : null;
    this.searchLimit = searchLimit;
    this.generalLimit = generalLimit;
    this.state = this.load(initialState);
  }

  getRawState(): QuotaLedgerFile {
    this.ensureToday();
    return { ...this.state };
  }

  hydrateRawState(raw: Partial<QuotaLedgerFile> | null): void {
    this.state = this.load(raw);
    this.dirty = false;
  }

  consumeDirty(): boolean {
    const wasDirty = this.dirty;
    this.dirty = false;
    return wasDirty;
  }

  private load(initialState?: Partial<QuotaLedgerFile> | null): QuotaLedgerFile {
    const today = getPacificDateKey();
    if (initialState && initialState.datePt === today) {
      return {
        datePt: today,
        searchCallsUsed: Math.max(0, Number(initialState.searchCallsUsed) || 0),
        generalUnitsUsed: Math.max(0, Number(initialState.generalUnitsUsed) || 0),
      };
    }
    if (this.filePath) {
      try {
        if (fs.existsSync(this.filePath)) {
          const parsed = JSON.parse(
            fs.readFileSync(this.filePath, 'utf8'),
          ) as Partial<QuotaLedgerFile>;
          if (parsed.datePt === today) {
            return {
              datePt: today,
              searchCallsUsed: Math.max(0, Number(parsed.searchCallsUsed) || 0),
              generalUnitsUsed: Math.max(0, Number(parsed.generalUnitsUsed) || 0),
            };
          }
        }
      } catch {
        // Ignore corrupt quota file and reset for today
      }
    }
    return { datePt: today, searchCallsUsed: 0, generalUnitsUsed: 0 };
  }

  private ensureToday(now: Date = new Date()): void {
    const today = getPacificDateKey(now);
    if (this.state.datePt !== today) {
      this.state = { datePt: today, searchCallsUsed: 0, generalUnitsUsed: 0 };
      this.persist();
    }
  }

  private persist(): void {
    this.dirty = true;
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  getStatus(now: Date = new Date()): QuotaStatus {
    this.ensureToday(now);
    return {
      datePt: this.state.datePt,
      resetsAtIso: getNextPacificMidnightIso(now),
      searchCallsUsed: this.state.searchCallsUsed,
      searchCallsLimit: this.searchLimit,
      searchCallsRemaining: Math.max(
        0,
        this.searchLimit - this.state.searchCallsUsed,
      ),
      generalUnitsUsed: this.state.generalUnitsUsed,
      generalUnitsLimit: this.generalLimit,
      generalUnitsRemaining: Math.max(
        0,
        this.generalLimit - this.state.generalUnitsUsed,
      ),
    };
  }

  recordRead(units = YOUTUBE_COST_READ, now: Date = new Date()): void {
    this.ensureToday(now);
    this.state.generalUnitsUsed += units;
    this.persist();
  }

  recordWrite(units = YOUTUBE_COST_WRITE, now: Date = new Date()): void {
    this.ensureToday(now);
    this.state.generalUnitsUsed += units;
    this.persist();
  }

  recordSearch(calls = 1, now: Date = new Date()): void {
    this.ensureToday(now);
    this.state.searchCallsUsed += calls;
    this.persist();
  }

  canSpendSearch(calls = 1, now: Date = new Date()): boolean {
    const status = this.getStatus(now);
    const safeCap = Math.min(this.searchLimit, YOUTUBE_SAFE_SEARCH_CALL_CAP);
    return status.searchCallsUsed + calls <= safeCap;
  }

  canSpendGeneral(units = YOUTUBE_COST_WRITE, now: Date = new Date()): boolean {
    const status = this.getStatus(now);
    const safeCap = Math.min(this.generalLimit, YOUTUBE_SAFE_GENERAL_UNIT_CAP);
    return status.generalUnitsUsed + units <= safeCap;
  }

  estimate(
    searchCallsNeeded: number,
    generalUnitsNeeded: number,
    now: Date = new Date(),
  ): QuotaEstimate {
    const status = this.getStatus(now);
    const safeSearchRemaining = Math.max(
      0,
      Math.min(this.searchLimit, YOUTUBE_SAFE_SEARCH_CALL_CAP) -
        status.searchCallsUsed,
    );
    const safeGeneralRemaining = Math.max(
      0,
      Math.min(this.generalLimit, YOUTUBE_SAFE_GENERAL_UNIT_CAP) -
        status.generalUnitsUsed,
    );

    const exceedsSearchBudget = searchCallsNeeded > safeSearchRemaining;
    const exceedsGeneralBudget = generalUnitsNeeded > safeGeneralRemaining;
    const canCompleteToday = !exceedsSearchBudget && !exceedsGeneralBudget;

    let resumableNote: string | undefined;
    if (!canCompleteToday) {
      const parts: string[] = [];
      if (exceedsSearchBudget) {
        parts.push(
          `needs ${searchCallsNeeded} official search calls (${safeSearchRemaining} remaining in today's safe search budget)`,
        );
      }
      if (exceedsGeneralBudget) {
        parts.push(
          `needs ${generalUnitsNeeded.toLocaleString()} write units (${safeGeneralRemaining.toLocaleString()} remaining today)`,
        );
      }
      resumableNote = `Sync will run up to today's safe YouTube quota limit (${parts.join('; ')}), save a checkpoint, and resume after midnight PT.`;
    }

    return {
      searchCallsNeeded,
      generalUnitsNeeded,
      exceedsSearchBudget,
      exceedsGeneralBudget,
      canCompleteToday,
      resumableNote,
    };
  }
}
