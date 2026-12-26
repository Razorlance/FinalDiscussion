import { expect, test } from '@playwright/test';

test('capture the README demo from the running application', async ({ page, isMobile }) => {
  test.skip(!process.env.CAPTURE_README || isMobile, 'Documentation capture is opt-in and desktop-only');
  const question = 'Какой API выбрать для пилота службы поддержки: OpenAI или Anthropic?';
  const dialog = page.getByRole('dialog');
  const capture = (file: string) => page.screenshot({ path: `docs/screenshots/${file}.png`, animations: 'disabled', scale: 'css' });
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('textbox', { name: /Вопрос для совета/ }).fill(question);
  await expect(page.getByRole('button', { name: 'Начать обсуждение' })).toBeEnabled();
  await capture('01-question');
  await page.getByRole('button', { name: 'Начать обсуждение' }).click();
  await dialog.getByRole('button', { name: 'Подтвердить запуск' }).click();
  await expect(page.getByRole('heading', { name: 'Бриф к обсуждению' })).toBeVisible();
  await page.getByRole('heading', { name: 'Бриф к обсуждению' }).evaluate(el => el.scrollIntoView({ block: 'center' }));
  await capture('02-brief');
  await page.getByRole('button', { name: 'Утвердить бриф' }).click();
  await dialog.getByRole('button', { name: 'Подтвердить бриф' }).click();
  await expect(page.getByRole('heading', { name: 'Делегаты совета' })).toBeVisible();
  await expect(page.getByText(/2 за исходный вариант · 2 за альтернативу/)).toBeVisible();
  await page.getByRole('heading', { name: 'Делегаты совета' }).evaluate(el => el.scrollIntoView({ block: 'start' }));
  await capture('03-roster');
  await page.getByRole('button', { name: 'Созвать совет' }).click();
  await dialog.getByRole('button', { name: 'Подтвердить состав' }).click();
  const answer = page.getByRole('textbox', { name: 'Ответы совету' });
  await answer.or(page.getByRole('textbox', { name: 'Ваш комментарий' })).first().waitFor();
  if (await answer.isVisible()) {
    await answer.fill('На тест есть две недели и 30 обезличенных обращений. Важны точность и стоимость.');
    await page.getByRole('button', { name: 'Отправить уточнение' }).click();
    await dialog.getByRole('button', { name: 'Подтвердить отправку' }).click();
  }
  await expect(page.getByRole('button', { name: 'Начать голосование' })).toBeEnabled();
  await page.getByLabel('Кому ответить').selectOption({ label: 'Alex' });
  await page.getByLabel('Ваш комментарий').fill('Как сравнить ответы на редких, но важных обращениях?');
  await page.getByRole('button', { name: 'Отправить комментарий' }).click();
  await expect(page.getByRole('log').getByText(/Отвечая на ваш комментарий/)).toBeAttached();
  await page.getByRole('heading', { name: 'Чат совета' }).scrollIntoViewIfNeeded();
  await capture('04-discussion');
  await page.getByRole('button', { name: 'Начать голосование' }).click();
  await dialog.getByRole('button', { name: 'Подтвердить голосование' }).click();
  const decision = page.getByRole('heading', { name: 'Голосование и решение' });
  await expect(page.getByText('РЕШЕНИЕ СОВЕТА', { exact: true })).toBeVisible();
  await expect(page.getByText('Решение готово', { exact: true })).toBeVisible();
  await decision.evaluate(element => element.scrollIntoView({ block: 'start' }));
  await capture('05-decision');
});
