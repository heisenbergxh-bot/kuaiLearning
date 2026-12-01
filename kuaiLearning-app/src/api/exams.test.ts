// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { importExam } from './exams';

afterEach(() => vi.unstubAllGlobals());
it('uploads the workbook as multipart without a JSON content type', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'draft' }) });
  vi.stubGlobal('fetch', fetcher);
  const file = new File(['excel'], '题库.xlsx');
  expect(await importExam(file, '制度考试')).toEqual({ id: 'draft' });
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toBe('/api/v1/exams/import');
  expect(init.headers['Content-Type']).toBeUndefined();
  expect(init.body.get('file')).toBe(file);
  expect(init.body.get('title')).toBe('制度考试');
  expect(init.credentials).toBe('include');
});
