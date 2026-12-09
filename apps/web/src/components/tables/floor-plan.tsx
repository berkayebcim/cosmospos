'use client';

import { Users } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { TableView } from '@cosmospos/types';
import { FLOOR_COLUMNS, FLOOR_ROWS } from '@cosmospos/validation';
import { TABLE_STATUS_LABELS, TABLE_STATUS_TONES } from '../../lib/menu-labels';

export type Placement = Pick<TableView, 'posX' | 'posY' | 'width' | 'height'>;

const overlaps = (a: Placement, b: Placement) =>
  a.posX < b.posX + b.width &&
  b.posX < a.posX + a.width &&
  a.posY < b.posY + b.height &&
  b.posY < a.posY + a.height;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Grid floor plan of one area. In edit mode tables can be dragged (pointer)
 * or moved with the arrow keys; a move onto another table is refused.
 */
export function FloorPlanCanvas({
  tables,
  editing,
  positions,
  onMove,
  onOpen,
}: {
  tables: TableView[];
  editing: boolean;
  positions: Record<string, Placement>;
  onMove: (id: string, next: Placement) => void;
  onOpen: (table: TableView) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; moved: boolean } | null>(
    null,
  );
  const place = (t: TableView): Placement => positions[t.id] ?? t;

  function tryMove(t: TableView, posX: number, posY: number) {
    const cur = place(t);
    const next = {
      ...cur,
      posX: clamp(posX, 0, FLOOR_COLUMNS - cur.width),
      posY: clamp(posY, 0, FLOOR_ROWS - cur.height),
    };
    if (next.posX === cur.posX && next.posY === cur.posY) return;
    if (tables.some((o) => o.id !== t.id && overlaps(next, place(o)))) return;
    onMove(t.id, next);
  }

  function cell(e: PointerEvent) {
    const box = ref.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / box.width) * FLOOR_COLUMNS,
      y: ((e.clientY - box.top) / box.height) * FLOOR_ROWS,
    };
  }

  function down(e: PointerEvent<HTMLButtonElement>, t: TableView) {
    if (!editing) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const c = cell(e);
    const p = place(t);
    setDrag({ id: t.id, dx: c.x - p.posX, dy: c.y - p.posY, moved: false });
  }

  function move(e: PointerEvent<HTMLButtonElement>, t: TableView) {
    if (!drag || drag.id !== t.id) return;
    const c = cell(e);
    const p = place(t);
    const x = Math.round(c.x - drag.dx);
    const y = Math.round(c.y - drag.dy);
    if (x !== p.posX || y !== p.posY) {
      tryMove(t, x, y);
      if (!drag.moved) setDrag({ ...drag, moved: true });
    }
  }

  function key(e: KeyboardEvent<HTMLButtonElement>, t: TableView) {
    if (!editing) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      e.key
    ];
    if (!d) return;
    e.preventDefault();
    const p = place(t);
    tryMove(t, p.posX + d[0]!, p.posY + d[1]!);
  }

  return (
    <div
      ref={ref}
      className={`relative w-full touch-none select-none overflow-hidden rounded-card-lg border border-border ${
        editing ? 'bg-surface-muted' : 'bg-surface'
      }`}
      style={{
        aspectRatio: `${FLOOR_COLUMNS} / ${FLOOR_ROWS}`,
        backgroundImage: editing
          ? 'linear-gradient(to right, var(--color-border) 1px, transparent 1px), linear-gradient(to bottom, var(--color-border) 1px, transparent 1px)'
          : 'radial-gradient(var(--color-border) 1px, transparent 1px)',
        backgroundSize: `${100 / FLOOR_COLUMNS}% ${100 / FLOOR_ROWS}%`,
      }}
    >
      {tables.map((t) => {
        const p = place(t);
        const dragging = drag?.id === t.id;
        return (
          <button
            key={t.id}
            type="button"
            onPointerDown={(e) => down(e, t)}
            onPointerMove={(e) => move(e, t)}
            onPointerUp={() => {
              const wasDrag = drag?.moved;
              setDrag(null);
              if (!wasDrag) onOpen(t);
            }}
            onPointerCancel={() => setDrag(null)}
            onKeyDown={(e) => key(e, t)}
            onClick={(e) => {
              // Keyboard activation (Enter/Space); pointer clicks are handled on pointer up.
              if (e.detail === 0) onOpen(t);
            }}
            aria-label={`Masa ${t.number}${t.name ? `, ${t.name}` : ''}, ${t.capacity} kişilik, ${
              TABLE_STATUS_LABELS[t.status]
            }${editing ? '. Ok tuşlarıyla taşıyın' : ''}`}
            className={`absolute flex flex-col items-center justify-center gap-0.5 border-2 p-1 text-center shadow-sm transition-[box-shadow,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
              t.shape === 'round' ? 'rounded-full' : 'rounded-xl'
            } ${t.isActive ? TABLE_STATUS_TONES[t.status] : 'border-dashed border-border bg-surface text-muted opacity-60'} ${
              editing
                ? dragging
                  ? 'z-10 scale-105 cursor-grabbing shadow-lg'
                  : 'cursor-grab hover:shadow-md'
                : 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md'
            }`}
            style={{
              left: `calc(${(p.posX / FLOOR_COLUMNS) * 100}% + 3px)`,
              top: `calc(${(p.posY / FLOOR_ROWS) * 100}% + 3px)`,
              width: `calc(${(p.width / FLOOR_COLUMNS) * 100}% - 6px)`,
              height: `calc(${(p.height / FLOOR_ROWS) * 100}% - 6px)`,
            }}
          >
            <span className="text-sm font-bold leading-none tabular-nums sm:text-base">
              {t.number}
            </span>
            <span className="hidden items-center gap-0.5 text-[11px] font-medium leading-none opacity-80 md:inline-flex">
              <Users className="size-3" aria-hidden />
              {t.capacity}
            </span>
          </button>
        );
      })}
    </div>
  );
}
