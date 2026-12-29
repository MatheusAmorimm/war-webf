import { expect, test } from '@playwright/test';

test.describe('WAR Tático E2E flows (M5)', () => {
  test('opens lobby, configures local game, renders map, toggles 2D/colorblind, inspects modals, and exits cleanly', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'WAR TÁTICO' })).toBeVisible();

    // Enter local setup and verify host-configurable rules (RN-40, RN-71).
    await page.getByRole('button', { name: /Modo Local/i }).click();
    await expect(page.getByText('Remanejamento (RN-40)')).toBeVisible();
    await expect(page.getByText('Tempo por turno (RN-71)')).toBeVisible();

    // Start local game with 1 human + 2 bots.
    await page.getByRole('button', { name: 'Iniciar Partida Local' }).click();

    // Instant secret objective modal opens revealed on match start (1 human).
    await expect(page.getByRole('heading', { name: 'SUA MISSÃO DE GUERRA' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Revelar Objetivo' })).toBeHidden();
    await page.getByRole('button', { name: 'Começar Guerra!' }).click();
    await expect(page.getByRole('heading', { name: 'SUA MISSÃO DE GUERRA' })).toBeHidden();

    // War room header & Grow Games bottom dock controls become visible.
    await expect(page.getByRole('button', { name: /Objetivo/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Cartas/i })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();

    // Open and close the prominent Cards modal from the bottom dock.
    await page.getByRole('button', { name: /Cartas/i }).click();
    await expect(page.getByRole('heading', { name: /CARTAS \(0\)/ })).toBeVisible();
    await page.getByRole('button', { name: 'Fechar' }).click();

    // Force switch to 2D SVG mode to verify fallback renderer works seamlessly in headless Edge.
    const modeBtn = page.getByRole('button', { name: /^(3D|2D)$/ });
    await modeBtn.waitFor({ state: 'visible' });
    if ((await modeBtn.textContent())?.trim() === '3D') {
      await modeBtn.click();
    }
    await expect(page.locator('#map-container svg')).toBeVisible({ timeout: 10_000 });

    // Toggle colorblind mode (symbols shown on player list & badges).
    await page.getByTitle('Modo daltônico (símbolos nos exércitos)').click();
    await expect(page.locator('#map-container svg text').first()).toBeVisible();

    // Open and reveal secret objective modal.
    await page.getByRole('button', { name: /Objetivo/ }).click();
    await expect(page.getByRole('heading', { name: 'OBJETIVO SECRETO' })).toBeVisible();
    await page.getByRole('button', { name: 'Revelar Objetivo' }).click();
    await page.getByRole('button', { name: 'Fechar' }).click();

    // Open rules modal and close it.
    await page.getByRole('button', { name: '?' }).click();
    await expect(page.getByRole('heading', { name: 'REGRAS ATIVAS DA SALA' })).toBeVisible();
    await page.getByRole('button', { name: 'Fechar' }).click();

    // Exit back to lobby via confirmation dialog (modal root precedes game header in DOM order).
    await page.getByRole('button', { name: 'Sair' }).click();
    await page.getByRole('button', { name: 'Sair' }).first().click();
    await expect(page.getByRole('heading', { name: 'WAR TÁTICO' })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('prefills room code from invite link query param and exposes spectator option', async ({
    page,
  }) => {
    await page.goto('/?room=ABC999');
    await expect(page.getByRole('heading', { name: 'Entrar em Sala Online' })).toBeVisible();
    await expect(page.getByPlaceholder('A7K9P2')).toHaveValue('ABC999');
    await expect(page.getByText(/Entrar como espectador/i)).toBeVisible();
  });
});

