import { expect, test } from '@playwright/test';

test('provider settings persist without showing the key', async ({ page, isMobile }) => {
  const provider = isMobile ? 'Anthropic (Claude)' : 'OpenRouter';
  const model = isMobile ? 'claude-test' : 'openai/gpt-test';
  await page.goto('/');
  if (isMobile) await page.getByRole('button', { name: 'Настройки и материалы', exact: true }).click();
  await page.getByRole('button', { name: 'API-провайдеры' }).click();
  const dialog = page.getByRole('dialog', { name: 'API-провайдеры' });
  await expect(dialog.getByRole('button', { name: 'OpenAI (ChatGPT)', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: provider, exact: true }).click();
  await dialog.getByLabel('API-ключ').fill('playwright-fake-key');
  await dialog.getByLabel('ID моделей').fill(model);
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(dialog.getByText(/Настройки обновлены/)).toBeVisible();
  await expect(dialog.getByLabel('API-ключ')).toHaveValue('');
  await dialog.getByRole('button', { name: 'Закрыть окно' }).click();
  await expect(page.getByLabel('Модель по умолчанию').getByRole('option', { name: `${provider} / ${model}`, exact: true })).toBeAttached();
  await page.getByRole('button', { name: 'API-провайдеры' }).click();
  await dialog.getByRole('button', { name: provider, exact: true }).click();
  await expect(dialog.getByLabel('ID моделей')).toHaveValue(model);
  await dialog.getByRole('button', { name: 'Сбросить локальные настройки' }).click();
  await expect(dialog.getByText('Ключ не задан', { exact: true })).toBeVisible();
});
