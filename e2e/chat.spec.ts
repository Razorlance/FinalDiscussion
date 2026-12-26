import { expect, test, type Page } from '@playwright/test';

const dialog = (page: Page) => page.getByRole('dialog');

test('previews Markdown tables and code alongside display math', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: /Вопрос для совета/ }).fill([
    '| Вариант | Балл |', '| --- | --- |', '| А | 5 |', '',
    '$$x^2$$', '', '```text', '$literal$', '```', '', '<b>сырой HTML</b>',
  ].join('\n'));
  const preview = page.locator('.math-preview');
  await expect(preview.getByRole('table')).toBeVisible();
  await expect(preview.locator('.katex-display')).toBeVisible();
  await expect(preview.locator('pre code')).toHaveText('$literal$');
  await expect(preview.locator('b')).toHaveCount(0);
});

async function start(page: Page, question: string) {
  await page.getByRole('textbox', { name: /Вопрос для совета/ }).fill(question);
  await page.getByRole('button', { name: 'Начать обсуждение' }).click();
  return dialog(page);
}

async function approveAndConvene(page: Page, omitFile = false) {
  await page.getByRole('button', { name: 'Утвердить бриф' }).click();
  if (omitFile) await dialog(page).getByRole('checkbox', { name: /Включить schedule\.txt/ }).uncheck();
  await dialog(page).getByRole('button', { name: 'Подтвердить бриф' }).click();
  await page.getByRole('button', { name: 'Созвать совет' }).click();
  if (omitFile) await expect(dialog(page).getByText('Материалы не выбраны.')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Подтвердить состав' }).click();
}

test('document consent, clarification, runoff and session history', async ({ page, isMobile }) => {
  const title = `Менять ли график команды (${isMobile ? 'телефон' : 'ПК'})?`;
  const question = `${title} demo clarify demo runoff`;
  await page.goto('/');
  await page.getByLabel('Прикрепить файл').setInputFiles({ name: 'schedule.txt', mimeType: 'text/plain', buffer: Buffer.from('Встречи дважды в неделю.') });
  await page.getByRole('checkbox', { name: /Включить/ }).first().check();
  if (isMobile) await page.keyboard.press('Escape');
  const consent = await start(page, question);
  await expect(consent.getByText(/schedule\.txt/)).toBeVisible();
  await consent.getByRole('button', { name: 'Подтвердить запуск' }).click();
  await approveAndConvene(page, true);
  await page.getByRole('textbox', { name: 'Ответы совету' }).fill('На пробный период есть две недели.');
  await page.getByRole('button', { name: 'Отправить уточнение' }).click();
  await dialog(page).getByRole('button', { name: 'Подтвердить отправку' }).click();
  const feed = page.getByRole('log', { name: 'Реплики обсуждения' });
  await expect(feed.getByText('Мнения участников', { exact: true }).first()).toBeAttached();
  await expect(page.getByText('РЕШЕНИЕ СОВЕТА', { exact: true })).toHaveCount(0);
  await page.getByLabel('Кому ответить').selectOption({ label: 'Alex' });
  await page.getByLabel('Ваш комментарий').fill('Можем ли мы сократить **пробный период** до $n=5$ дней?');
  await expect(page.locator('.math-preview .katex')).toBeVisible();
  await expect(page.locator('.math-preview strong')).toHaveText('пробный период');
  await page.getByRole('button', { name: 'Отправить комментарий' }).click();
  await expect(feed.getByText('Кому: Alex', { exact: true })).toBeAttached();
  await expect(feed.getByText(/Отвечая на ваш комментарий/)).toHaveCount(1);
  await expect(feed.locator('[data-stance="neutral"]').last().getByText('Независимая оценка')).toBeVisible();
  await expect(feed.locator('[data-stance="neutral"]').last().locator('.katex')).toBeVisible();
  await expect(feed.locator('[data-stance="neutral"]').last().locator('.rich-text strong')).toHaveText('пробный период');
  await page.getByRole('button', { name: 'Начать голосование' }).click();
  await dialog(page).getByRole('button', { name: 'Подтвердить голосование' }).click();
  await expect(page.getByText('РЕШЕНИЕ СОВЕТА', { exact: true })).toBeVisible();
  await expect(page.getByText(/Раунд 2/i).first()).toBeVisible();

  if (isMobile) await page.getByRole('button', { name: 'Сессии', exact: true }).click();
  await page.getByRole('button', { name: 'Новая сессия', exact: true }).first().click();
  await expect(page.getByRole('textbox', { name: /Вопрос для совета/ })).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: 'Сессии', exact: true }).click();
  const session = page.getByRole('navigation', { name: 'История сессий' }).getByRole('button', { name: title });
  await session.click();
  await expect(page.getByText('РЕШЕНИЕ СОВЕТА', { exact: true })).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(width).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Удалить сессию' }).click();
  await dialog(page).getByRole('button', { name: 'Подтвердить удаление' }).click();
  if (isMobile) await page.getByRole('button', { name: 'Сессии', exact: true }).click();
  await expect(session).toHaveCount(0);
});

test('shows absence of majority instead of choosing a winner', async ({ page }) => {
  await page.goto('/');
  const consent = await start(page, 'Оставить ли текущий порядок? demo split');
  await consent.getByRole('button', { name: 'Подтвердить запуск' }).click();
  await approveAndConvene(page);
  await page.getByRole('button', { name: 'Начать голосование' }).click();
  await dialog(page).getByRole('button', { name: 'Подтвердить голосование' }).click();
  await expect(page.getByRole('heading', { name: 'Большинство не достигнуто' })).toBeVisible();
  await expect(page.getByText('РЕШЕНИЕ СОВЕТА', { exact: true })).toHaveCount(0);
});

test('requires explicit confirmation for edited, unbalanced delegations', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: /Вопрос для совета/ }).fill('Как выбрать подход к пилоту?');
  await page.getByRole('button', { name: 'Начать обсуждение' }).click();
  await dialog(page).getByRole('button', { name: 'Подтвердить запуск' }).click();
  await expect(page.getByText(/непосредственную угрозу жизни/)).toBeVisible();
  await page.getByRole('button', { name: 'Утвердить бриф' }).click();
  await dialog(page).getByRole('button', { name: 'Подтвердить бриф' }).click();
  await expect(page.getByText(/2 за исходный вариант · 2 за альтернативу/)).toBeVisible();
  await page.getByLabel('Должность: Alex').fill('Руководитель пилота');
  await page.getByLabel('Сторона: Alex').selectOption('support');
  await page.getByLabel('Позиция: Alex').fill('Поддерживает короткий пилот с проверкой результатов.');
  await expect(page.getByText(/Возможен перекос/)).toBeVisible();
  const id = await page.evaluate(async () => {
    const payload = await (await fetch('/api')).json();
    const conversationId: string = payload.conversations[0].id;
    const conversation = await (await fetch(`/api?conversation=${conversationId}`)).json();
    return { conversationId, runId: conversation.runs.at(-1).id as string };
  });
  const rejected = await page.evaluate(async ({ conversationId, runId }) => (await fetch('/api', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start-council', conversationId, runId, assignments: {},
      edits: { 'persona-1': { role: 'Руководитель пилота', stance: 'support', position: 'Поддерживает короткий пилот.' } } }),
  })).status, id);
  expect(rejected).toBe(409);
  await page.getByRole('button', { name: 'Созвать совет' }).click();
  await expect(dialog(page).getByText(/Руководитель пилота/)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Подтвердить состав с перекосом' }).click();
  await expect(page.getByRole('button', { name: 'Начать голосование' })).toBeVisible();
  await page.locator('summary').filter({ hasText: 'Состав совета' }).click();
  await expect(page.getByRole('region', { name: 'Делегаты совета' }).getByText('Руководитель пилота', { exact: true })).toBeVisible();
});

test('SSE resumes after the last saved event', async ({ page, baseURL, request }) => {
  const created = await request.post('/api', { headers: { Origin: baseURL! }, data: { action: 'create' } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  for (const title of ['One', 'Two']) {
    const response = await request.post('/api', { headers: { Origin: baseURL! }, data: { action: 'rename', conversationId: id, title } });
    expect(response.ok()).toBeTruthy();
  }
  await page.goto('/');
  const events = await page.evaluate(async (id) => {
    const url = `/api/events?conversation=${id}`;
    const signal = AbortSignal.timeout(6000);
    async function take(cursor: string, expected: number) {
      const response = await fetch(url, { headers: { 'Last-Event-ID': cursor }, signal });
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        while (!signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const matches = [...buffer.matchAll(/id: (\d+)\nevent: change\ndata: \{"kind":"renamed"\}\n\n/g)];
          if (matches.length >= expected) return matches.map(match => match[1]);
        }
      } finally { await reader.cancel(); }
      throw new Error('No saved event');
    }
    const original = await take('0', 2);
    return { original, replayed: await take(original[0], 1) };
  }, id);
  expect(events.replayed).toEqual(events.original.slice(1));
});
