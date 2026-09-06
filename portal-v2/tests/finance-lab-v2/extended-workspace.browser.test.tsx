// Hermetic hydrated React/Chromium UI test. Synthetic GET fixtures and exact telemetry only: not cloud, auth or provider proof.
// FINANCE_LAB_BROWSER_TEST=1 node node_modules/vitest/vitest.mjs run tests/finance-lab-v2/extended-workspace.browser.test.tsx
import { readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { chromium, expect as browserExpect } from '@playwright/test';
import { expect, it } from 'vitest';
import { EXTENDED_SKILLS } from '@/lib/finance-lab-v2/catalog';
import { LAB_SKILLS } from '@/lib/finance-lab/catalog';
import { dcfWorkbook, sensitivityAnalysis, candlestickAnalysis, macroTracker, stockMonitoring } from '@/lib/finance-lab-v2/calculations';
import { getResearchSample } from '../../../research-backend/src/finance-lab-v2/samples';
import type { ResearchSkillId } from '../../../research-backend/src/finance-lab-v2/methods';

it.skipIf(process.env.FINANCE_LAB_BROWSER_TEST !== '1')('hydrates all nineteen editors in the real shell without overflow, lost drafts or implicit POSTs', async () => {
  const ids = LAB_SKILLS.map(s => s.id);
  // Standalone hydration has no Next router runtime; only framework Link is replaced by its native anchor equivalent.
  const bundle = await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import FinanceLab from './components/finance-lab/FinanceLab';createRoot(document.getElementById('root')).render(<FinanceLab initialSkill="equity.dcf-workbook" allowedSkills={${JSON.stringify(ids)}} enabledSkills={${JSON.stringify(ids)}}/>);`, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', loader: { '.css': 'empty' }, define: { 'process.env.NODE_ENV': '"production"' }, alias: { '@': process.cwd() }, plugins: [{ name: 'hermetic-next-link', setup(builder) { builder.onResolve({ filter: /^next\/link$/ }, () => ({ path: 'next-link', namespace: 'hermetic' })); builder.onLoad({ filter: /.*/, namespace: 'hermetic' }, () => ({ contents: `import React from 'react';export default function Link(props){return React.createElement('a',props)}`, resolveDir: process.cwd() })); } }] });
  const css = readFileSync('components/finance-lab/lab.css', 'utf8') + readFileSync('components/finance-lab-v2/extended.css', 'utf8');
  const screenshots = mkdtempSync(join(tmpdir(), 'finance-lab-extended-browser-'));
  const browser = await chromium.launch({ headless: true });
  const errors: string[] = [], posts: string[] = [], unexpected: string[] = [], observations: unknown[] = [], telemetry: string[] = [];
  const calculations = [dcfWorkbook, sensitivityAnalysis, candlestickAnalysis, macroTracker, stockMonitoring];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (['error', 'warning'].includes(message.type())) errors.push(message.text()); });
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() === 'POST' && url.origin === 'http://127.0.0.1:39871' && url.pathname === '/api/activity' && !url.search) {
        const body=request.postDataJSON();expect(Object.keys(body).sort()).toEqual(['route','skillId']);expect(body.route).toBe('/finance/lab');expect(ids).toContain(body.skillId);telemetry.push(body.skillId);
        return route.fulfill({status:204,body:''});
      }
      if (request.method() !== 'GET') { posts.push(request.url()); return route.abort(); }
      if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}${css}</style><body><p style="margin:0;padding:8px;background:#fff3cd">隔离浏览器测试 · 仅合成 GET 教学材料 · 非云端验证</p><div id="root"></div></body></html>` });
      if (url.pathname.startsWith('/api/')) {
        const skillId = url.searchParams.get('skillId');
        let response: unknown = { runs: [], nextCursor: null };
        if (url.searchParams.get('sample') === 'true') {
          const descriptor = calculations.find(s => s.id === skillId);
          response = descriptor ? { input: descriptor.sample, sampleId: `hermetic:${skillId}:synthetic` } : getResearchSample(skillId as ResearchSkillId);
        } else if (url.searchParams.get('jobs') === 'true') response = { jobs: [] };
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(response) });
      }
      unexpected.push(request.url()); return route.abort();
    });
    await page.goto('http://127.0.0.1:39871/finance/lab');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const workspace = page.locator('.ext-workspace');
    const selectSkill = async (id: string) => {
      if (await page.locator('.lab-mobile-select').isVisible()) await page.locator('.lab-mobile-select select').selectOption(id);
      else await page.locator(`nav button[data-skill="${id}"]`).click();
    };
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const skill of EXTENDED_SKILLS) {
        await selectSkill(skill.id);
        await browserExpect(workspace.locator('h1')).toHaveText(skill.title);
        await browserExpect(workspace.locator('fieldset input').first()).toBeVisible();
        await browserExpect(workspace.getByRole('button', { name: '运行当前输入', exact: true })).toBeEnabled();
        const dimensions = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
        observations.push({ skillId: skill.id, width, ...dimensions });
        expect(dimensions.document, `${skill.id} ${width}px; screenshots ${screenshots}`).toBeLessThanOrEqual(width);
        for (const control of await workspace.locator('input,select,textarea,button').all()) if (await control.isVisible()) await browserExpect(control).toHaveAccessibleName(/\S/);
        const editable = workspace.locator('fieldset input[type="text"]').first();
        const original = await editable.inputValue();
        await editable.fill(`${original} UI`);
        await browserExpect(workspace.getByText('样例改编 · 仍为合成数据', { exact: true })).toBeVisible();
        await editable.fill(original);
        await editable.focus(); await page.keyboard.press('Tab');
        expect(await page.evaluate(() => document.activeElement?.tagName)).toMatch(/INPUT|SELECT|TEXTAREA|BUTTON/);
        expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe('solid');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        if (width === 390) {
          const row = workspace.locator('.lab-input-table tbody tr').first();
          const controls = row.locator('input,select,button');
          if (await controls.count()) {
            await controls.first().focus();
            for (let i = 1; i < await controls.count(); i++) await page.keyboard.press('Tab');
            await browserExpect(controls.last()).toBeFocused();
            expect(await row.locator('xpath=ancestor::div[contains(@class,"lab-scroll")]').evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
          }
          if (skill.kind === 'research') {
            const text = workspace.locator('textarea').last(), originalText = await text.inputValue();
            await text.fill(`${originalText}\nSYNTHETIC UI EDIT: retained source text.`);
            await browserExpect(text).toHaveValue(`${originalText}\nSYNTHETIC UI EDIT: retained source text.`);
            await text.fill(originalText);
          }
        }
        if (['equity.dcf-workbook', 'research.company-deep-report'].includes(skill.id)) await page.screenshot({ path: join(screenshots, `${skill.id}-${width}.png`), fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await selectSkill('equity.dcf-workbook');
    await workspace.locator('input[data-path="wacc"]').fill('0.15');
    await selectSkill('research.company-onepager');
    await browserExpect(page.locator('.ext-workspace')).toBeHidden();
    const originalInput = page.locator('.lab-workspace input[data-path]').first();
    const originalDraft = await originalInput.inputValue();
    await originalInput.fill(`${originalDraft} Hermetic`);
    await selectSkill('equity.dcf-workbook');
    await browserExpect(workspace.locator('input[data-path="wacc"]')).toHaveValue('0.15');
    await workspace.locator('input[data-path="wacc"]').fill('');
    await browserExpect(workspace.locator('input[data-path="wacc"]')).toHaveValue('');
    await browserExpect(workspace.getByRole('button', { name: '运行当前输入', exact: true })).toBeDisabled();
    await selectSkill('research.company-onepager');
    await browserExpect(page.locator('.lab-workspace input[data-path]').first()).toHaveValue(`${originalDraft} Hermetic`);
    expect(observations).toHaveLength(57);
    expect(new Set(telemetry)).toEqual(new Set([...EXTENDED_SKILLS.map(s=>s.id),'research.company-onepager']));
    expect(errors).toEqual([]); expect(posts).toEqual([]); expect(unexpected).toEqual([]);
  } finally {
    console.info(JSON.stringify({ proof: 'hermetic synthetic GET UI plus exact allowlisted telemetry only', screenshots, errors, posts, unexpected, observations, telemetry }));
    await browser.close();
  }
}, 120_000);
