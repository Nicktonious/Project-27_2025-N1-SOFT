import { useMemo, useRef, useState, type MouseEvent } from 'react';
import type { ChannelChangeEvent } from '@shared/scenario.schema.ts';
import { Button } from '../ui/Button.tsx';
import styles from './ChannelTimingDiagram.module.css';

interface ChannelTimingDiagramProps {
    events: ChannelChangeEvent[];
}

const ZOOM_STEPS = [1, 2, 5, 10, 20] as const;
const BASE_TRACK_WIDTH = 680;

function formatSignalValue(val: unknown): string {
    if (val === undefined) return 'undef';
    if (val === null) return 'null';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
}

function getSegmentToneClass(val: unknown): string {
    if (val === 0 || val === false || val === 'OFF' || val === 'IDLE' || val === 'CLOSED') {
        return styles.segIdle;
    }
    if (val === 'ERR' || val === 'ERROR' || val === 'FAULT' || val === 'SHORT') {
        return styles.segWarn;
    }
    if (val === 1 || val === true || val === 'OK') {
        return styles.segZero;
    }
    return styles.segActive;
}

export function ChannelTimingDiagram({ events }: ChannelTimingDiagramProps) {
    const [filter, setFilter] = useState('');
    const [zoomIdx, setZoomIdx] = useState(0);
    const [cursorRatio, setCursorRatio] = useState<number | null>(null);
    const tracksRef = useRef<HTMLDivElement>(null);

    const zoom = ZOOM_STEPS[zoomIdx];

    const { lanes, startTs, totalSpan } = useMemo(() => {
        if (events.length === 0) {
            return { lanes: [], startTs: 0, totalSpan: 100 };
        }
        const minTs = events[0].timestamp;
        const maxTs = events[events.length - 1].timestamp;
        const span = Math.max(maxTs - minTs, 100);

        const byChannel = new Map<string, ChannelChangeEvent[]>();
        for (const ev of events) {
            const list = byChannel.get(ev.channel);
            if (list) list.push(ev);
            else byChannel.set(ev.channel, [ev]);
        }

        return {
            lanes: Array.from(byChannel.entries()),
            startTs: minTs,
            totalSpan: span,
        };
    }, [events]);

    if (events.length === 0) return null;

    const query = filter.trim().toLowerCase();
    const visibleLanes = query
        ? lanes.filter(([ch]) => ch.toLowerCase().includes(query))
        : lanes;

    const handleTracksMouseMove = (e: MouseEvent<HTMLDivElement>) => {
        const el = tracksRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0) return;
        const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        setCursorRatio(ratio);
    };

    const cursorMs = cursorRatio !== null ? Math.round(cursorRatio * totalSpan) : null;

    return (
        <div className={styles.wrapper}>
            <div className={styles.toolbar}>
                <span>Всего смен сигналов: {events.length} ({lanes.length} кан.)</span>
                <div className={styles.controls}>
                    <div className={styles.zoomGroup}>
                        <Button
                            size="sm"
                            variant="secondary"
                            disabled={zoomIdx === 0}
                            title="Уменьшить масштаб"
                            onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
                        >
                            −
                        </Button>
                        <span className={styles.zoomLabel}>{zoom}x</span>
                        <Button
                            size="sm"
                            variant="secondary"
                            disabled={zoomIdx === ZOOM_STEPS.length - 1}
                            title="Увеличить масштаб"
                            onClick={() => setZoomIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))}
                        >
                            +
                        </Button>
                        {zoomIdx !== 0 && (
                            <Button size="sm" variant="secondary" onClick={() => setZoomIdx(0)}>
                                1x
                            </Button>
                        )}
                    </div>
                    <input
                        className={styles.filterInput}
                        placeholder="Фильтр по каналу..."
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                    />
                </div>
            </div>

            <div className={styles.chart}>
                <div className={styles.namesCol}>
                    <div className={styles.namesHeader}>Канал</div>
                    {visibleLanes.map(([channel]) => (
                        <span key={channel} className={styles.channelName} title={channel}>
                            {channel}
                        </span>
                    ))}
                </div>

                <div
                    ref={tracksRef}
                    className={styles.tracksCol}
                    style={{ minWidth: `${BASE_TRACK_WIDTH * zoom}px` }}
                    onMouseMove={handleTracksMouseMove}
                    onMouseLeave={() => setCursorRatio(null)}
                >
                    <div className={styles.axisTrack}>
                        <span className={`${styles.axisTick} ${styles.axisTickFirst}`}>0 мс</span>
                        <span className={styles.axisTick} style={{ left: '25%' }}>
                            {Math.round(totalSpan * 0.25)} мс
                        </span>
                        <span className={styles.axisTick} style={{ left: '50%' }}>
                            {Math.round(totalSpan * 0.5)} мс
                        </span>
                        <span className={styles.axisTick} style={{ left: '75%' }}>
                            {Math.round(totalSpan * 0.75)} мс
                        </span>
                        <span className={`${styles.axisTick} ${styles.axisTickLast}`}>{totalSpan} мс</span>
                    </div>

                    {visibleLanes.map(([channel, chEvents]) => (
                        <div key={channel} className={styles.track}>
                            {chEvents.map((ev, idx) => {
                                const nextTs = chEvents[idx + 1]?.timestamp ?? startTs + totalSpan;
                                const leftPct = ((ev.timestamp - startTs) / totalSpan) * 100;
                                const widthPct = ((nextTs - ev.timestamp) / totalSpan) * 100;
                                const label = formatSignalValue(ev.value);
                                const elapsed = ev.timestamp - startTs;
                                const nextElapsed = nextTs - startTs;

                                return (
                                    <div
                                        key={`${ev.timestamp}-${idx}`}
                                        className={`${styles.segment} ${getSegmentToneClass(ev.value)}`}
                                        style={{ left: `${leftPct}%`, width: `${Math.min(widthPct, 100 - leftPct)}%` }}
                                        title={`${channel} = ${label} (+${elapsed} мс → +${nextElapsed} мс)`}
                                    >
                                        {label}
                                    </div>
                                );
                            })}
                        </div>
                    ))}

                    {cursorRatio !== null && cursorMs !== null && (
                        <div className={styles.cursorLine} style={{ left: `${cursorRatio * 100}%` }}>
                            <span
                                className={`${styles.cursorBadge} ${cursorRatio > 0.85 ? styles.cursorBadgeFlip : ''}`}
                            >
                                +{cursorMs} мс
                            </span>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
