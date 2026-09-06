// Opt-in real Chromium regression: FINANCE_LAB_BROWSER_TEST=1 npx vitest run tests/finance-lab/responsive.browser.test.tsx
// Static React render only: no auth, server, hydration, account, or production request.
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium, expect as browserExpect } from '@playwright/test';
import { expect, it } from 'vitest';
import BusinessEditor from '@/components/finance-lab/BusinessEditor';
import { LAB_SKILLS } from '@/lib/finance-lab/catalog';
import { sampleDraft, type Data } from '@/lib/finance-lab/model';
import { sampleInput as onepagerSample } from '@/lib/finance-kernels/company-onepager';
import { adaptOnePager, demoCurrent } from '@/lib/finance-kernels/company-update';

it.skipIf(process.env.FINANCE_LAB_BROWSER_TEST !== '1')('contains all ten editors at narrow widths without hiding tables or labels', async () => {
  const css = readFileSync(join(process.cwd(), 'components/finance-lab/lab.css'), 'utf8');
  const screenshots = mkdtempSync(join(tmpdir(), 'finance-lab-responsive-'));
  const browser = await chromium.launch({ headless: true });
  const observations: unknown[] = [];
  const errors: string[] = [], requests: string[] = [];
  try {
    const context = await browser.newContext();
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (['error', 'warning'].includes(message.type())) errors.push(message.text()); });
    for (const width of [390, 320, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      for (const skill of LAB_SKILLS.filter(s => s.ready).sort((a, b) => Number(b.id === 'equity.trading-comps') - Number(a.id === 'equity.trading-comps'))) {
        const baselineRunId = '11111111-1111-4111-8111-111111111111';
        const draft = sampleDraft(skill.id) ?? { baselineRunId, current: demoCurrent(adaptOnePager(onepagerSample, baselineRunId)) } as unknown as Data;
        const markup = renderToStaticMarkup(<div className="finance-lab"><aside className="lab-sidebar">Local sample</aside><main className="lab-main"><div className="lab-workspace"><h1>{skill.title}</h1><section className="lab-panel"><h2>准备输入</h2><fieldset><BusinessEditor skill={skill} draft={draft} onChange={() => {}}/></fieldset></section></div></main></div>);
        const html = (styles: string) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}${styles}</style></head><body>${markup}</body></html>`;
        if (width === 390 && skill.id === 'equity.trading-comps') {
          // Negative control reproduces the original defect using the same actual editor.
          await page.setContent(html(css.replace('.lab-field{position:relative}', '').replace('.lab-fields>*{min-width:0}', '')));
          const original = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
          observations.push({ skill: skill.id, original });
          await page.screenshot({ path: join(screenshots, 'trading-comps-390-before.png'), fullPage: true });
          expect(original.document).toBeGreaterThan(width);
        }
        await page.setContent(html(css));
        const measure = () => page.evaluate(() => ({
          viewport: window.innerWidth, document: document.documentElement.scrollWidth,
          tables: [...document.querySelectorAll<HTMLElement>('.lab-scroll')].map(el => ({ width: el.clientWidth, content: el.scrollWidth, overflow: getComputedStyle(el).overflowX })),
          outside: [...document.querySelectorAll<HTMLElement>('body *')].filter(el => el.checkVisibility() && !el.closest('.lab-scroll') && el.getBoundingClientRect().right > window.innerWidth).slice(0, 12).map(el => ({ tag: el.tagName, class: el.className, right: el.getBoundingClientRect().right, parent: el.parentElement?.className })),
          unboundLabels: [...document.querySelectorAll<HTMLElement>('.lab-input-table .lab-field>span')].filter(el => getComputedStyle(el).position === 'absolute' && !el.closest('.lab-field')?.isSameNode(el.offsetParent)).length,
        }));
        const before = await measure(); observations.push({ skill: skill.id, width, ...before });
        if (width === 390 && skill.id === 'equity.trading-comps') await page.screenshot({ path: join(screenshots, 'trading-comps-390.png'), fullPage: true });
        expect(before.document, `${skill.id} at ${width}px: ${JSON.stringify(before)}; screenshot ${screenshots}`).toBeLessThanOrEqual(width);
        expect(before.unboundLabels, `${skill.id}: hidden table labels need a containing block`).toBe(0);
        expect(before.tables.every(t => t.overflow === 'auto')).toBe(true);
        if (width === 390) {
          // Every visible form control keeps a readable programmatic label.
          for (const control of await page.locator('input,select,textarea').all()) if (await control.isVisible()) await browserExpect(control).toHaveAccessibleName(/\S/);
          const firstRowInputs = page.locator('.lab-input-table tbody tr').first().locator('input,select');
          if (await firstRowInputs.count()) {
            await firstRowInputs.first().focus();
            await page.keyboard.press('Tab');
            const focus = await page.evaluate(() => ({ path: document.activeElement?.getAttribute('data-path'), outline: getComputedStyle(document.activeElement!).outlineStyle }));
            expect(focus.path).toBeTruthy(); expect(focus.outline).toBe('solid');
            // Reach an initially off-screen cell with real keyboard focus; scroll must stay in its wrapper.
            for (let n = 2; n < await firstRowInputs.count(); n++) await page.keyboard.press('Tab');
            expect((await measure()).document, `${skill.id} after tabbing`).toBeLessThanOrEqual(width);
            if (skill.id === 'equity.trading-comps') expect(await page.locator('.lab-scroll').first().evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
          }
          const disclosure = page.locator('.lab-scroll details>summary').first();
          if (await disclosure.count()) {
            await disclosure.focus(); await page.keyboard.press('Enter');
            await browserExpect(disclosure.locator('..')).toHaveAttribute('open', '');
            expect((await measure()).document, `${skill.id} with full fields open`).toBeLessThanOrEqual(width);
            const detailLabel = disclosure.locator('..').locator('.lab-fields .lab-field>span:visible').first();
            if (await detailLabel.count()) {
              await browserExpect(detailLabel).toHaveCSS('position', 'static');
              await browserExpect(detailLabel).toHaveCSS('clip-path', 'none');
            }
          }
        }
      }
    }
    expect(observations).toHaveLength(51);
    expect(errors).toEqual([]); expect(requests).toEqual([]);
  } finally {
    console.info(JSON.stringify({ screenshots, observations, errors, requests }));
    await browser.close();
  }
}, 120_000);
