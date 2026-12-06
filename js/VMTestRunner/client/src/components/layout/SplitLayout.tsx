import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import styles from './AppShell.module.css';

const SPLIT_STORAGE_KEY = 'vmtestrunner:splitPct';

function readInitialSplitPct(): number {
    try {
        const val = Number(localStorage.getItem(SPLIT_STORAGE_KEY));
        return Number.isFinite(val) && val >= 25 && val <= 75 ? val : 55;
    } catch {
        return 55;
    }
}

interface SplitLayoutProps {
    left: ReactNode;
    right: ReactNode;
    leftLabel?: string;
    rightLabel?: string;
}

export function SplitLayout({
    left,
    right,
    leftLabel = 'Конфигуратор',
    rightLabel = 'Результаты',
}: SplitLayoutProps) {
    const [splitPct, setSplitPct] = useState<number>(readInitialSplitPct);
    const [collapsedPane, setCollapsedPane] = useState<'left' | 'right' | null>(null);
    const mainRef = useRef<HTMLElement>(null);

    const handleSplitterPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
        if ((e.target as HTMLElement).closest('button')) return;
        const container = mainRef.current;
        if (!container) return;
        e.preventDefault();
        const rect = container.getBoundingClientRect();

        const onMove = (moveEv: PointerEvent) => {
            const pct = ((moveEv.clientX - rect.left) / rect.width) * 100;
            const clamped = Math.min(75, Math.max(25, Math.round(pct)));
            setSplitPct(clamped);
            localStorage.setItem(SPLIT_STORAGE_KEY, String(clamped));
        };
        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
    };

    return (
        <main ref={mainRef} className={styles.main}>
            {collapsedPane === 'left' ? (
                <div className={styles.collapsedPane}>
                    <button
                        type="button"
                        className={styles.collapseBtn}
                        title={`Развернуть: ${leftLabel}`}
                        onClick={() => setCollapsedPane(null)}
                    >
                        ▶
                    </button>
                    <span className={styles.collapsedLabel}>{leftLabel}</span>
                </div>
            ) : (
                <div
                    className={collapsedPane === 'right' ? styles.paneFull : styles.pane}
                    style={collapsedPane === null ? { width: `calc(${splitPct}% - 17px)` } : undefined}
                >
                    {left}
                </div>
            )}

            {collapsedPane === null && (
                <div
                    className={styles.splitter}
                    title="Потяните для изменения ширины панелей"
                    onPointerDown={handleSplitterPointerDown}
                >
                    <button
                        type="button"
                        className={styles.collapseBtn}
                        title={`Свернуть: ${leftLabel}`}
                        onClick={() => setCollapsedPane('left')}
                    >
                        ◀
                    </button>
                    <button
                        type="button"
                        className={styles.collapseBtn}
                        title={`Свернуть: ${rightLabel}`}
                        onClick={() => setCollapsedPane('right')}
                    >
                        ▶
                    </button>
                    <div className={styles.splitterLine} />
                </div>
            )}

            {collapsedPane === 'right' ? (
                <aside className={styles.collapsedPane}>
                    <button
                        type="button"
                        className={styles.collapseBtn}
                        title={`Развернуть: ${rightLabel}`}
                        onClick={() => setCollapsedPane(null)}
                    >
                        ◀
                    </button>
                    <span className={styles.collapsedLabel}>{rightLabel}</span>
                </aside>
            ) : (
                <aside
                    className={collapsedPane === 'left' ? styles.paneFull : styles.pane}
                    style={collapsedPane === null ? { width: `calc(${100 - splitPct}% - 17px)` } : undefined}
                >
                    {right}
                </aside>
            )}
        </main>
    );
}
