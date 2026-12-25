import { test } from '@playwright/test';
import { seConnecter } from './outils/connexion';
test('v', async ({ page }) => { await seConnecter(page,'admin'); await page.goto('/liste/devis'); await page.waitForTimeout(1500);
 await page.getByRole('button',{name:/^Modifier la vue/}).click(); await page.waitForTimeout(800); await page.getByRole('button',{name:'Colonnes et source'}).click(); await page.waitForTimeout(500); const t = await page.locator('dialog[open]').first().ariaSnapshot(); console.log(t.length, t.slice(0,1500), '.....', t.slice(-2500)); });
