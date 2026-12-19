export function CompareDelta({ text, change, preferred }: { text: string; change: number | null; preferred?: 'higher' | 'lower' }) {
  if (change === null) return <span className="dash">—</span>;
  const direction = change === 0 ? 'flat' : change > 0 ? 'up' : 'down';
  const tone = direction === 'flat' || !preferred ? 'neutral' : (change > 0) === (preferred === 'higher') ? 'gain' : 'loss';
  return <span className="cmp-delta" data-direction={direction} data-tone={tone}>{text}</span>;
}
