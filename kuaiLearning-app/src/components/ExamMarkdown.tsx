import { lazy, Suspense } from 'react';

const Markdown = lazy(() => import('react-markdown'));

export function ExamMarkdown({ children }: { children: string }) {
  return <div className="min-w-0 break-words text-sm leading-7 [&_p]:my-2 [&_h1]:mb-2 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:font-semibold [&_h3]:mb-2 [&_h3]:mt-3 [&_h3]:font-semibold [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1 [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-[var(--color-bg-subtle)] [&_pre]:p-3 [&_pre]:text-xs [&_code]:font-mono [&_code]:text-[0.9em] [&_a]:text-[var(--color-accent)] [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--color-border)] [&_blockquote]:pl-3">
    <Suspense fallback={<p className="whitespace-pre-wrap">{children}</p>}><Markdown skipHtml disallowedElements={['img']}>{children}</Markdown></Suspense>
  </div>;
}
