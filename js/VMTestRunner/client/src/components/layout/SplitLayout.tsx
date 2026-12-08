import { useEffect, useState, type ReactNode } from 'react';
import { Group, Panel, Separator, usePanelRef } from 'react-resizable-panels';
import styles from './AppShell.module.css';

interface SplitLayoutProps {
    left: ReactNode;
    right: ReactNode;
    leftLabel?: string;
    rightLabel?: string;
}

function useIsCompactLayout(maxWidth = 960): boolean {
    const [isCompact, setIsCompact] = useState(() =>
        typeof window !== 'undefined' ? window.matchMedia(`(max-width: ${maxWidth}px)`).matches : false,
    );

    useEffect(() => {
        const media = window.matchMedia(`(max-width: ${maxWidth}px)`);
        const onChange = () => setIsCompact(media.matches);
        media.addEventListener('change', onChange);
        return () => media.removeEventListener('change', onChange);
    }, [maxWidth]);

    return isCompact;
}

export function SplitLayout({
    left,
    right,
    // leftLabel = 'Конфигуратор',
    // rightLabel = 'Результаты',
}: SplitLayoutProps) {
    const isCompact = useIsCompactLayout();
    const leftPanelRef = usePanelRef();
    const rightPanelRef = usePanelRef();
    // const [leftCollapsed, setLeftCollapsed] = useState(false);
    // const [rightCollapsed, setRightCollapsed] = useState(false);

    if (isCompact) {
        return (
            <div className={styles.compactStack}>
                <div className={styles.pane}>{left}</div>
                <div className={styles.pane}>{right}</div>
            </div>
        );
    }

    return (
        <Group className={styles.splitGroup} orientation="horizontal">
            <Panel
                panelRef={leftPanelRef}
                defaultSize="55%"
                minSize="25%"
                collapsible
                collapsedSize="0%"
                // onResize={() => setLeftCollapsed(leftPanelRef.current?.isCollapsed() ?? false)}
                className={styles.pane}
            >
                <div className={styles.paneInner}>{left}</div>
            </Panel>

            <Separator className={styles.splitter} aria-label="Разделитель панелей">
                {/* {leftCollapsed ? (
                    <button
                        type="button"
                        className={styles.collapseBtn}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => leftPanelRef.current?.expand()}
                        title={`Развернуть: ${leftLabel}`}
                    >
                        ▶
                    </button>
                ) : (
                    !rightCollapsed && (
                        <button
                            type="button"
                            className={styles.collapseBtn}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => leftPanelRef.current?.collapse()}
                            title={`Свернуть: ${leftLabel}`}
                        >
                            ◀
                        </button>
                    )
                )} */}

                <div className={styles.splitterLine} />

                {/* {rightCollapsed ? (
                    <button
                        type="button"
                        className={styles.collapseBtn}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => rightPanelRef.current?.expand()}
                        title={`Развернуть: ${rightLabel}`}
                    >
                        ◀
                    </button>
                ) : (
                    !leftCollapsed && (
                        <button
                            type="button"
                            className={styles.collapseBtn}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => rightPanelRef.current?.collapse()}
                            title={`Свернуть: ${rightLabel}`}
                        >
                            ▶
                        </button>
                    )
                )} */}
            </Separator>

            <Panel
                panelRef={rightPanelRef}
                defaultSize="45%"
                minSize="25%"
                collapsible
                collapsedSize="0%"
                // onResize={() => setRightCollapsed(rightPanelRef.current?.isCollapsed() ?? false)}
                className={styles.pane}
            >
                <div className={styles.paneInner}>{right}</div>
            </Panel>
        </Group>
    );
}
