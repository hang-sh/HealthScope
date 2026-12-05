import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface ChartTip {
  x: number;
  y: number;
  title: string;
  rows: { label: string; value: string }[];
  note?: string;
}

export function ChartTooltip({ tooltip }: { tooltip: ChartTip | null }) {
  const ref = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (tooltip && ref.current) setHeight(ref.current.getBoundingClientRect().height);
  }, [tooltip]);
  if (!tooltip) return null;
  const left = Math.max(8, Math.min(tooltip.x + 12, window.innerWidth - 270));
  const top = Math.max(8, Math.min(tooltip.y + 14, window.innerHeight - (height || (86 + tooltip.rows.length * 22 + (tooltip.note ? 40 : 0))) - 8));
  return createPortal(<aside ref={ref} className="chart-tooltip" role="tooltip" style={{ left, top }}>
    <strong>{tooltip.title}</strong>
    <dl>{tooltip.rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>
    {tooltip.note && <p>{tooltip.note}</p>}
  </aside>, document.body);
}

export function svgCoordinates(svg: SVGSVGElement, clientX: number, clientY: number): [number, number] {
  const matrix = svg.getScreenCTM();
  if (!matrix) return [0, 0];
  const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  return [point.x, point.y];
}
