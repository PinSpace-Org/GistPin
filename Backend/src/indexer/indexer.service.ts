import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { SorobanService, GistRegistryEvent } from '../soroban/soroban.service';
import { GistRepository, PG_UNIQUE_VIOLATION } from '../gists/gist.repository';
import { GeoService } from '../geo/geo.service';
import { IndexerState } from './indexer-state.entity';
import { EventLogRepository } from './event-log.repository';

/** Permanently invalid event: safe to skip. Any other error is treated as transient. */
class MalformedEventError extends Error {}

@Injectable()
export class IndexerService {
  private readonly logger = new Logger(IndexerService.name);

  private readonly cursorName = 'gist-indexer';

  /**
   * Prevent overlapping polling cycles.
   */
  private polling = false;

  constructor(
    private readonly soroban: SorobanService,
    private readonly gistRepository: GistRepository,
    private readonly geoService: GeoService,
    private readonly eventLogRepository: EventLogRepository,

    @InjectRepository(IndexerState)
    private readonly indexerStateRepository: Repository<IndexerState>,
  ) {}

  /**
   * Poll Soroban every 10 seconds.
   */
  @Interval(10_000)
  async poll(): Promise<void> {
    if (this.polling) {
      this.logger.debug('Indexer poll already running; skipping tick');
      return;
    }

    this.polling = true;

    try {
      const lastProcessedLedger = await this.getLastProcessedLedger();

      const events = await this.soroban.getEventsSince(lastProcessedLedger);

      if (events.length === 0) {
        return;
      }

      this.logger.log(`Indexer: ${events.length} new event(s) from ledger ${lastProcessedLedger}`);

      let highestProcessedLedger = lastProcessedLedger;

      for (const event of events) {
        // Log every decoded event — including types handleEvent doesn't
        // otherwise persist to the gists table — so stats can be derived
        // from the log alone. Isolated from handleEvent's own
        // success/failure: a log-write failure must not skip the
        // gists-table update, and vice versa.
        try {
          await this.eventLogRepository.record(event);
        } catch (err) {
          this.logger.warn(
            `Failed to log event at ledger ${event.ledger}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }

        try {
          await this.handleEvent(event);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (!(err instanceof MalformedEventError)) {
            // Transient failure: stop here so the event is retried next poll.
            this.logger.warn(`Stopping at event in ledger ${event.ledger}: ${message}`);
            highestProcessedLedger = Math.max(
              lastProcessedLedger,
              Math.min(highestProcessedLedger, event.ledger - 1),
            );
            break;
          }
          // Malformed events are skipped so they cannot wedge the indexer.
          this.logger.warn(`Skipping event at ledger ${event.ledger}: ${message}`);
        }

        highestProcessedLedger = Math.max(highestProcessedLedger, event.ledger);
      }

      if (highestProcessedLedger > lastProcessedLedger) {
        await this.saveLastProcessedLedger(highestProcessedLedger);

        this.logger.debug(`Indexer cursor advanced to ledger ${highestProcessedLedger}`);
      }
    } catch (err) {
      this.logger.error(
        'Indexer poll failed',
        err instanceof Error ? err.message : String(err),
        err instanceof Error ? err.stack : undefined,
      );
    } finally {
      this.polling = false;
    }
  }

  /**
   * Handle one decoded Soroban event.
   *
   * Event-specific persistence can be moved into a
   * dedicated persistence handler when that issue lands.
   */
  private async handleEvent(event: GistRegistryEvent): Promise<void> {
    switch (event.type) {
      case 'gist_posted': {
        const { gist } = event;
        if (!gist) {
          throw new MalformedEventError(`Missing gist payload for ${event.type} event`);
        }
        if (!gist.gistId || !gist.locationCell) {
          throw new MalformedEventError(`Malformed gist event at ledger ${event.ledger}`);
        }
        const alreadyIndexed = await this.gistRepository.existsByStellarGistId(gist.gistId);
        if (alreadyIndexed) {
          this.logger.debug(`Gist ${gist.gistId} already indexed — skipping duplicate insert`);
          break;
        }
        const { lat, lon } = this.geoService.decode(gist.locationCell);
        try {
          await this.gistRepository.create({
            content: '',
            lat,
            lon,
            location_cell: gist.locationCell,
            content_hash: gist.contentHash,
            stellar_gist_id: gist.gistId,
            tx_hash: null,
          });
          this.logger.debug(`Indexed gist_posted: ${gist.gistId}`);
        } catch (err) {
          const code = (err as { code?: string })?.code;
          if (code === PG_UNIQUE_VIOLATION) {
            this.logger.debug(`Gist ${gist.gistId} unique violation — duplicate event handled`);
          } else {
            throw err;
          }
        }
        break;
      }

      case 'gist_edited': {
        const { gist } = event;
        if (!gist?.gistId) {
          throw new MalformedEventError(`Malformed gist_edited event at ledger ${event.ledger}`);
        }
        await this.gistRepository.updateContentHash(gist.gistId, gist.contentHash);
        this.logger.debug(`Indexed gist_edited: ${gist.gistId}`);
        break;
      }

      case 'gist_deleted':
      case 'gist_removed': {
        await this.gistRepository.setGistActive(event.gistId, false);
        this.logger.debug(`Indexed ${event.type}: ${event.gistId}`);
        break;
      }

      case 'gist_hidden': {
        await this.gistRepository.setGistHidden(event.gistId, true);
        this.logger.debug(`Indexed gist_hidden: ${event.gistId}`);
        break;
      }

      case 'gist_unhidden': {
        await this.gistRepository.setGistHidden(event.gistId, false);
        this.logger.debug(`Indexed gist_unhidden: ${event.gistId}`);
        break;
      }

      case 'gist_reported': {
        await this.gistRepository.updateReportCount(event.gistId, event.count);
        this.logger.debug(`Indexed gist_reported: ${event.gistId} count=${event.count}`);
        break;
      }

      default:
        this.logger.debug(`Skipping non-indexable event: ${(event as { type: string }).type}`);
    }
  }

  /**
   * Load the persisted cursor from PostgreSQL. If no cursor exists yet,
   * seed it from the current chain ledger rather than starting from
   * genesis (Soroban RPC also rejects startLedger: 0 outright).
   */
  private async getLastProcessedLedger(): Promise<number> {
    const state = await this.indexerStateRepository.findOne({
      where: {
        name: this.cursorName,
      },
    });

    if (!state) {
      const latestLedger = await this.soroban.getLatestLedger();

      this.logger.log(`No indexer cursor found; seeding from current ledger ${latestLedger}`);

      await this.saveLastProcessedLedger(latestLedger);

      return latestLedger;
    }

    return state.lastProcessedLedger;
  }

  /**
   * Persist the latest processed ledger.
   */
  private async saveLastProcessedLedger(ledger: number): Promise<void> {
    let state = await this.indexerStateRepository.findOne({
      where: {
        name: this.cursorName,
      },
    });

    if (!state) {
      state = this.indexerStateRepository.create({
        name: this.cursorName,
        lastProcessedLedger: ledger,
      });
    } else {
      state.lastProcessedLedger = ledger;
    }

    await this.indexerStateRepository.save(state);
  }
}
