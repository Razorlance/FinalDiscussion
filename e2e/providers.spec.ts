import { expect, test } from '@playwright/test';

test('provider settings show a failed check and allow retry without showing the saved key', async ({ page, isMobile }) => {
  const provider = isMobile ? 'DeepSeek' : 'OpenRouter';
  const id = isMobile ? 'deepseek' : 'openrouter';
  const model = isMobile ? 'deepseek-flash' : 'openai/gpt-test';
  let configured = false;
  let attempts = 0;
  await page.route('**/api/providers', async route => {
    if (route.request().method() === 'POST') {
      const data = route.request().postDataJSON();
      if (data.action === 'save') {
        expect(data.models).toEqual([model]);
        if (++attempts === 1) return route.fulfill({ status: 422, json: { error: 'Модель недоступна. Настройки не сохранены.' } });
        configured = true;
      } else configured = false;
    }
    return route.fulfill({ json: { providers: ['openai', 'anthropic', 'openrouter', 'deepseek'].map(item => ({
      provider: item, models: item === id && configured ? [model] : [], hasKey: item === id && configured, source: item === id && configured ? 'local' : 'none',
    })) } });
  });
  await page.goto('/');
  if (isMobile) await page.getByRole('button', { name: 'Настройки и материалы', exact: true }).click();
  await page.getByRole('button', { name: 'API-провайдеры' }).click();
  const dialog = page.getByRole('dialog', { name: 'API-провайдеры' });
  await expect(dialog.getByRole('button', { name: 'OpenAI (ChatGPT)', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: provider, exact: true }).click();
  await dialog.getByLabel('API-ключ').fill('playwright-fake-key');
  await dialog.getByLabel('ID моделей').fill(model);
  const save = dialog.getByRole('button', { name: 'Проверить и сохранить', exact: true });
  await save.click();
  await expect(dialog.getByRole('alert')).toContainText('Настройки не сохранены');
  await expect(dialog.getByLabel('API-ключ')).toHaveValue('playwright-fake-key');
  await save.click();
  await expect(dialog.getByText(/Все модели прошли проверку/)).toBeVisible();
  await expect(dialog.getByLabel('API-ключ')).toHaveValue('');
  await dialog.getByRole('button', { name: 'Закрыть окно' }).click();
  await page.getByRole('button', { name: 'API-провайдеры' }).click();
  await dialog.getByRole('button', { name: provider, exact: true }).click();
  await expect(dialog.getByLabel('ID моделей')).toHaveValue(model);
  await dialog.getByRole('button', { name: 'Сбросить локальные настройки' }).click();
  await expect(dialog.getByText('Ключ не задан', { exact: true })).toBeVisible();
});
