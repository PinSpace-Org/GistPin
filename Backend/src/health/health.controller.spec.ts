import { DataSource } from 'typeorm';

import { HealthController } from './health.controller';

describe('HealthController', () => {
  let query: jest.Mock;
  let controller: HealthController;

  beforeEach(() => {
    query = jest.fn();
    controller = new HealthController({ query } as unknown as DataSource);
  });

  it('reports ok when the database and PostGIS checks pass', async () => {
    query.mockResolvedValueOnce([{ '?column?': 1 }]).mockResolvedValueOnce([{ version: '3.4.0' }]);

    const result = await controller.check();

    expect(result.status).toBe('ok');
    expect(result.services.database).toEqual({ status: 'ok' });
    expect(result.services.postgis).toEqual({ status: 'ok', message: 'PostGIS 3.4.0' });
    expect(new Date(result.timestamp).toISOString()).toBe(result.timestamp);
  });

  it.each([
    [true, false],
    [false, true],
    [true, true],
  ])('returns a redacted 503 for failures (database %s, PostGIS %s)', async (db, gis) => {
    for (const failed of [db, gis]) {
      if (failed) query.mockRejectedValueOnce(new Error('private connection details'));
      else query.mockResolvedValueOnce([{ version: '3.4.0' }]);
    }
    const unavailable = { status: 'error', message: 'database unavailable' };
    await expect(controller.check()).rejects.toMatchObject({
      status: 503,
      response: {
        status: 'degraded',
        services: {
          database: db ? unavailable : { status: 'ok' },
          postgis: gis ? unavailable : { status: 'ok', message: 'PostGIS 3.4.0' },
        },
      },
    });
  });
});
