import { useMemo } from 'react';
import { useAppStore } from '../lib/store';
import { getHeatmap } from '../lib/selectors';
import { fmtDateShort } from '../lib/utils';

export function Heatmap({ weeks = 18 }: { weeks?: number }) {
  const state = useAppStore();
  const data = useMemo(() => getHeatmap(state, weeks), [state, weeks]);
  const weekCount = Math.ceil(data.cells.length / 7);
  const monthLabels = useMemo(() => {
    const labels: Array<{ column: number; label: string }> = [];
    let previous = -1;
    for (let i = 0; i < weekCount; i += 1) {
      const date = data.cells[i * 7]?.date;
      if (!date) continue;
      if (date.getMonth() !== previous) {
        labels.push({ column: i, label: `${date.getMonth() + 1}月` });
        previous = date.getMonth();
      }
    }
    return labels;
  }, [data.cells, weekCount]);

  return (
    <div className="heatmap-wrap">
      <div className="heatmap-head">
        <span>过去 {weeks} 周</span>
        <span className="heatmap-total">{data.total} 次提取</span>
      </div>
      <div className="heatmap-body">
        <div className="heatmap-weekdays" aria-hidden="true">
          <span />
          <span>一</span>
          <span />
          <span>三</span>
          <span />
          <span>五</span>
          <span />
        </div>
        <div className="heatmap-main">
          <div className="heatmap-months" style={{ gridTemplateColumns: `repeat(${weekCount}, 1fr)` }}>
            {Array.from({ length: weekCount }, (_, index) => {
              const label = monthLabels.find((item) => item.column === index);
              return <span key={index}>{label?.label ?? ''}</span>;
            })}
          </div>
          <div
            className="heatmap-grid"
            style={{ gridTemplateColumns: `repeat(${weekCount}, 1fr)`, gridTemplateRows: 'repeat(7, 1fr)' }}
          >
            {data.cells.map((cell) => (
              <div
                key={cell.key}
                className="heatmap-cell"
                data-level={cell.level}
                title={`${fmtDateShort(cell.date)} · ${cell.count} 次提取`}
                aria-label={`${fmtDateShort(cell.date)}，${cell.count} 次提取`}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="heatmap-legend">
        <span>少</span>
        {[0, 1, 2, 3, 4].map((level) => (
          <i key={level} data-level={level} />
        ))}
        <span>多</span>
      </div>
    </div>
  );
}
