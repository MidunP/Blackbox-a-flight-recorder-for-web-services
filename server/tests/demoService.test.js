import { expect, it } from 'vitest';
import { findDemoService } from '../../demo-target/src/demoService.js';

it('never attributes a simulated deploy to an unrelated or ambiguous service', () => {
  const base = 'http://127.0.0.1:4000';
  const other = { url: base + '0/health' };
  const demo = { url: base + '/health' };
  expect(() => findDemoService([other], base)).toThrow('SERVICE_ID');
  expect(() => findDemoService([demo, demo], base)).toThrow('SERVICE_ID');
  expect(findDemoService([other, demo], base)).toBe(demo);
});
