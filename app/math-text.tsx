import katex from 'katex';
import { memo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { splitMath } from '../lib/math';

export const MathText = memo(function MathText({ text }: { text: string }) {
  return <>{splitMath(text).map((part, index) => {
    if (part.display === undefined) return part.text;
    try {
      const html = katex.renderToString(part.text, { displayMode: part.display, trust: false, maxExpand: 200, maxSize: 15, strict: 'ignore' });
      return <span key={index} className={part.display ? 'math-block' : 'math-inline'} dangerouslySetInnerHTML={{ __html: html }} />;
    } catch {
      return <code key={index} className="math-invalid" title="Формула не распознана">{part.text}</code>;
    }
  })}</>;
});

export const RichText = memo(function RichText({ text }: { text: string }) {
  const source = splitMath(text, true).map(part => part.display === undefined ? part.text
    : part.display ? `\n\n$$\n${part.text}\n$$\n\n` : `$${part.text}$`).join('');
  return <div className="rich-text"><Markdown skipHtml disallowedElements={['img', 'input']} unwrapDisallowed
    remarkPlugins={[remarkGfm, remarkMath, remarkBreaks]}
    rehypePlugins={[[rehypeKatex, { trust: false, maxExpand: 200, maxSize: 15, strict: 'ignore' }]]}
    components={{
      a: ({ href, children }) => href && /^https?:\/\//i.test(href)
        ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <>{children}</>,
      table: ({ children }) => <div className="rich-table" tabIndex={0} role="region" aria-label="Таблица"><table>{children}</table></div>,
    }}>{source}</Markdown></div>;
});

export function MathPreview({ text, hint = false }: { text: string; hint?: boolean }) {
  const hasMath = splitMath(text).some(part => part.display !== undefined);
  return <>{hint && <p className="hint math-hint">Поддерживаются Markdown и LaTeX: <code>$…$</code> в строке, <code>$$…$$</code> отдельным блоком.</p>}
    {text.trim() && <details className="math-preview" open={hasMath || undefined}><summary>Предпросмотр Markdown и LaTeX</summary><RichText text={text} /></details>}</>;
}
