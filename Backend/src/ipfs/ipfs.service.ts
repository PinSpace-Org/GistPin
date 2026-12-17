import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';

export interface PinResult {
  cid: string;
  mock: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryableIpfsError(err: unknown): boolean {
  const msg = String((err as any)?.message ?? err ?? '');
  const statusMatch = msg.match(/\b(\d{3})\b/);
  const status = statusMatch ? Number(statusMatch[1]) : undefined;
  if (status) {
    if (status === 429) return true;
    if (status >= 500) return true;
    return false; // 4xx (except 429) are not retryable
  }
  // network/timeout/abort errors are retryable
  return true;
}

async function withRetry<T>(
  fn: () => Promise<T>,
  label: string,
  maxAttempts = 3,
  logger?: Logger,
): Promise<T> {
  let lastError: Error = new Error('Unknown error');
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err as Error;
      logger?.warn(`${label} attempt ${attempt}/${maxAttempts} failed: ${lastError.message}`);
      const retryable = isRetryableIpfsError(err);
      if (!retryable || attempt >= maxAttempts) break;
      const backoffMs = Math.min(4000, 250 * 2 ** (attempt - 1));
      await sleep(backoffMs);
    }
  }
  throw lastError;
}

@Injectable()
export class IpfsService {
  private readonly logger = new Logger(IpfsService.name);
  private readonly devMode: boolean;
  private readonly maxRetries: number;
  private readonly gateway: string;
  private readonly timeoutMs: number;

  private readonly apiKey?: string;
  private readonly secretKey?: string;
  private readonly apiUrl: string;

  constructor(private readonly config: ConfigService) {
    const apiKey = this.config.get<string>('PINATA_API_KEY');
    const secretKey = this.config.get<string>('PINATA_SECRET_KEY');
    this.apiKey = apiKey;
    this.secretKey = secretKey;
    this.apiUrl = this.config.get<string>('PINATA_API_URL', 'https://api.pinata.cloud');
    this.maxRetries = this.config.get<number>('IPFS_RETRY_ATTEMPTS', 3);
    this.timeoutMs = this.config.get<number>('IPFS_TIMEOUT_MS', 10000);
    this.gateway = this.config.get<string>('ipfs.gateway', 'https://gateway.pinata.cloud/ipfs');
    this.devMode = !apiKey || !secretKey;

    if (this.devMode) {
      this.logger.warn('IPFS running in DEV MODE — mock CIDs will be generated');
    }
  }

  async pinJson(content: Record<string, unknown>): Promise<PinResult> {
    if (this.devMode) return this.mockPin(content);

    return withRetry(
      async () => {
        // Pinata's REST API directly (no SDK, so no axios dependency chain).
        const res = await fetch(`${this.apiUrl}/pinning/pinJSONToIPFS`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            pinata_api_key: this.apiKey as string,
            pinata_secret_api_key: this.secretKey as string,
          },
          body: JSON.stringify({
            pinataContent: content,
            pinataMetadata: { name: `gist-${Date.now()}` },
          }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!res.ok) throw new Error(`IPFS pin failed: ${res.status}`);
        const result = (await res.json()) as { IpfsHash?: string };
        if (!result.IpfsHash) throw new Error('IPFS pin failed: response had no IpfsHash');
        return { cid: result.IpfsHash, mock: false };
      },
      'IPFS.pinJson',
      this.maxRetries,
      this.logger,
    );
  }

  async getJson(cid: string): Promise<Record<string, unknown>> {
    if (this.devMode || cid.startsWith('mock_')) {
      return { cid, mock: true, retrieved_at: new Date().toISOString() };
    }

    return withRetry(
      async () => {
        const url = `${this.gateway}/${cid}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });
        if (!res.ok) throw new Error(`IPFS fetch failed: ${res.status}`);
        return res.json() as Promise<Record<string, unknown>>;
      },
      'IPFS.getJson',
      this.maxRetries,
      this.logger,
    );
  }

  private mockPin(content: Record<string, unknown>): PinResult {
    const hash = createHash('sha256')
      .update(JSON.stringify(content) + randomBytes(4).toString('hex'))
      .digest('hex')
      .slice(0, 32);
    const cid = `mock_Qm${hash}`;
    this.logger.debug(`DEV MODE: mock CID ${cid}`);
    return { cid, mock: true };
  }
}
