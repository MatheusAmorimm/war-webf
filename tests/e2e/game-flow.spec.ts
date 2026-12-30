import { expect, test } from '@playwright/test';

test.describe('Fronteira Global E2E flows (Auth → Hub → Lobby → Game)', () => {
  test('boots on Login screen, switches PT/EN, enters Hub as guest, picks avatar, blocks offensive name, defends XSS, and plays match cleanly', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    let xssTriggered = false;
    page.on('dialog', async (d) => {
      xssTriggered = true;
      await d.dismiss();
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'FRONTEIRA GLOBAL' })).toBeVisible();

    // Language switcher: PT -> EN -> PT
    await page.getByRole('button', { name: /🇧🇷 PT/i }).click();
    await expect(page.getByRole('heading', { name: 'GLOBAL FRONTIER' })).toBeVisible();
    await page.getByRole('button', { name: /🇺🇸 EN/i }).click();
    await expect(page.getByRole('heading', { name: 'FRONTEIRA GLOBAL' })).toBeVisible();

    // Enter Hub as Guest (works with or without Supabase configured).
    const guestBtn = page.getByRole('button', { name: /Convidado/i });
    await expect(guestBtn).toBeVisible();
    await guestBtn.click();

    // Hub screen with all 4 core sections.
    await expect(page.getByRole('heading', { name: 'HUB DE COMANDO' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Jogar/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Ver Perfil/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Ver Conquistas/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Amigos/i })).toBeVisible();

    // Open Account/Profile Dossier and verify Avatar picker works for guests.
    await page.getByRole('button', { name: /Convidado/i }).first().click();
    await expect(page.getByText('Avatar & Foto de Perfil')).toBeVisible();
    await page.getByRole('button', { name: 'Almirante' }).click();
    await page.getByRole('button', { name: '← Fechar' }).click();

    // Navigate Hub -> Lobby -> Local vs IA.
    await page.getByRole('button', { name: /Jogar/i }).first().click();
    await expect(page.getByRole('heading', { name: 'SALAS DE GUERRA' })).toBeVisible();
    await page.getByRole('button', { name: /Modo Local/i }).click();
    await expect(page.getByText('Remanejamento (RN-40)')).toBeVisible();
    await expect(page.getByText('Tempo por turno (RN-71)')).toBeVisible();

    // Regression: <select> empire & difficulty dropdowns must preserve distinct configured values
    // (previously defaulted to "Alexandre — Macedônia (Laranja)" / "Fácil" because el() set value before appending options).
    const empireSelectValues = await page
      .locator('select:visible')
      .evaluateAll((nodes) =>
        nodes
          .map((n) => (n as HTMLSelectElement).value)
          .filter((v) => ['orange', 'blue', 'brown', 'purple', 'green', 'red', 'white', 'yellow'].includes(v))
      );
    expect(empireSelectValues).toEqual(['blue', 'red', 'green']);

    // Offensive/extremist name must be blocked before match starts.
    const nameInput = page.locator('input[type="text"]:visible').first();
    await nameInput.fill('Hitler');
    await page.getByRole('button', { name: 'Iniciar Partida Local' }).click();
    await expect(page.getByText(/não são permitidos/i)).toBeVisible();

    // Inject XSS attempt into player name input (maxLength 16 safely truncates, textContent prevents execution).
    await nameInput.fill('<script>alert(1)</script>');

    // Start local game with 1 human + 2 bots.
    await page.getByRole('button', { name: 'Iniciar Partida Local' }).click();

    // Instant secret objective modal opens revealed on match start (1 human).
    await expect(page.getByRole('heading', { name: 'SUA MISSÃO DE GUERRA' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Revelar Objetivo' })).toBeHidden();
    await page.getByRole('button', { name: 'Começar Guerra!' }).click();
    await expect(page.getByRole('heading', { name: 'SUA MISSÃO DE GUERRA' })).toBeHidden();

    // Header & bottom dock controls become visible.
    await expect(page.getByRole('button', { name: /Objetivo/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Cartas/i })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();

    // Open and close the prominent Cards modal via keyboard shortcut (C / Esc).
    await page.keyboard.press('c');
    await expect(page.getByRole('heading', { name: /CARTAS \(0\)/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: /CARTAS \(0\)/ })).toBeHidden();

    // Force switch to 2D SVG mode to verify fallback renderer & dashed maritime routes render.
    const modeBtn = page.getByRole('button', { name: /^(3D|2D)$/ });
    await modeBtn.waitFor({ state: 'visible' });
    if ((await modeBtn.textContent())?.trim() === '3D') {
      await modeBtn.click();
    }
    await expect(page.locator('#map-container svg')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#map-container svg path[data-sea-route="franca--egito"], #map-container svg path[data-sea-route="egito--franca"]')).toBeVisible();

    // Toggle colorblind mode.
    await page.getByTitle('Modo daltônico (símbolos nos exércitos)').click();
    await expect(page.locator('#map-container svg text').first()).toBeVisible();

    // Open secret objective modal (immediately revealed per user request).
    await page.getByRole('button', { name: /Objetivo/ }).click();
    await expect(page.getByRole('heading', { name: 'OBJETIVO SECRETO' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Revelar Objetivo' })).toBeHidden();
    await expect(page.getByText('CONFIDENCIAL • ORDEM DE COMBATE')).toBeVisible();
    await page.getByRole('button', { name: 'Fechar' }).click();

    // Open rules & keyboard shortcuts modal via shortcut (H / Esc).
    await page.keyboard.press('h');
    await expect(page.getByRole('heading', { name: 'REGRAS ATIVAS DA SALA' })).toBeVisible();
    await expect(page.getByText('Atalhos de Teclado:')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'REGRAS ATIVAS DA SALA' })).toBeHidden();

    // Exit back to Hub via confirmation dialog.
    await page.getByRole('button', { name: 'Sair' }).click();
    await page.getByRole('button', { name: 'Sair' }).first().click();
    await expect(page.getByRole('heading', { name: 'HUB DE COMANDO' })).toBeVisible();

    expect(xssTriggered).toBe(false);
    expect(pageErrors).toEqual([]);
  });

  test('strips ?room= from URL immediately and prefills Join Room after entering as guest', async ({
    page,
  }) => {
    await page.goto('/?room=ABC999');

    // URL must be cleaned immediately so no room code remains in address bar/history.
    await expect(page).toHaveURL(/\/$/);

    await page.getByRole('button', { name: /Convidado/i }).click();
    await expect(page.getByRole('heading', { name: 'Entrar em Sala Online' })).toBeVisible();
    await expect(page.getByPlaceholder('A7K9P2')).toHaveValue('ABC999');
    await expect(page.getByText(/Entrar como espectador/i)).toBeVisible();
  });

  test('shows landscape rotation prompt on mobile portrait and keeps landscape HUD compact', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    // Portrait mobile prompt must appear with PWA install CTA and dismiss cleanly.
    await expect(page.getByRole('heading', { name: 'Gire o celular para a horizontal' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Baixar App/i }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Continuar na vertical' }).click();
    await expect(page.getByRole('heading', { name: 'Gire o celular para a horizontal' })).toBeHidden();

    // Rotate to landscape phone viewport and start a local match.
    await page.setViewportSize({ width: 844, height: 390 });
    await page.getByRole('button', { name: /Convidado/i }).click();
    await expect(page.getByRole('heading', { name: 'HUB DE COMANDO' })).toBeVisible();
    await page.getByRole('button', { name: /Jogar/i }).first().click();
    await page.getByRole('button', { name: /Modo Local/i }).click();
    await page.getByRole('button', { name: 'Iniciar Partida Local' }).click();

    await expect(page.getByRole('heading', { name: 'SUA MISSÃO DE GUERRA' })).toBeVisible();
    await page.getByRole('button', { name: 'Começar Guerra!' }).click();

    // Verify ultra-compact header & bottom dock heights on mobile landscape.
    const headerBox = await page.locator('.war-game-header').boundingBox();
    const dockBox = await page.locator('.war-bottom-dock').boundingBox();
    expect(headerBox?.height ?? 999).toBeLessThanOrEqual(46);
    expect(dockBox?.height ?? 999).toBeLessThanOrEqual(68);

    // Mobile drawer toggle should be visible and open/close the players/chat sidebar.
    const drawerBtn = page.getByRole('button', { name: 'Jogadores e Chat' });
    await expect(drawerBtn).toBeVisible();
    await drawerBtn.click();
    await expect(page.getByRole('button', { name: 'Fechar painel' })).toBeVisible();
    await page.getByRole('button', { name: 'Fechar painel' }).click();

    expect(pageErrors).toEqual([]);
  });
});
