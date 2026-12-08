import { BadRequestException, NotFoundException, type ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { HttpExceptionFilter } from './http-exception.filter.js';

function host() {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const h = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ id: 'req-12345678', method: 'GET', url: '/x' }),
    }),
  } as unknown as ArgumentsHost;
  return { h, status, json };
}

describe('HttpExceptionFilter', () => {
  const filter = new HttpExceptionFilter();

  it('formats HttpExceptions with request id', () => {
    const { h, status, json } = host();
    filter.catch(new NotFoundException('Masa bulunamadı'), h);
    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 404,
        message: 'Masa bulunamadı',
        requestId: 'req-12345678',
      }),
    );
  });

  it('exposes validation details as an array', () => {
    const { h, json } = host();
    filter.catch(new BadRequestException(['name too short']), h);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Validation failed', details: ['name too short'] }),
    );
  });

  it('hides internal error messages', () => {
    const { h, status, json } = host();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    filter.catch(new Error('relation "secret_table" does not exist'), h);
    expect(status).toHaveBeenCalledWith(500);
    const body = json.mock.calls[0]?.[0] as { message: string };
    expect(body.message).not.toContain('secret_table');
  });
});
